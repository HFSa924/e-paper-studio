"""Build AFE Lite and qualify an already authorized, signed Experimental DFU archive."""

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from nordic import key_fingerprint, load_package, read_bounded, require, unique_json
from release import (
    AFE_GATT_VERSION, APP_LIMIT, APP_START, DEFAULT_EVIDENCE, FIRMWARE, FLASH, FWID, PAGE, PROFILE,
    app_image, bank_space, check_package, check_target, read_evidence, referenced, sha, version_allowed, write_outputs,
)
from upstream_candidates import (
    APP_INPUTS, REVISION, SDK, TAG, command, compile_application, encoded_json, git, memory_report,
    package_details, pinned_upstream, reference_report, stage_source,
)

IMAGE = "AFE-Lite.elf"
DIRECT_NAME = "AFE-Lite-nRF52811-SSD1619-DIRECT-OTA-EXPERIMENTAL.zip"
# The bootloader hardware and application versions are separate from GATT version bytes.
EXPECTED_DFU = {
    "type": "application-only",
    "hardwareVersion": 52,
    "softDeviceFwid": FWID,
    "applicationVersion": 0x1B,
    "debug": False,
}


def write_bundle(destination, files):
    checksums = "".join(f"{sha(data)}  {name}\n" for name, data in files.items())
    write_outputs(destination, {**files, "SHA256SUMS": checksums.encode()})


def memory_map(memory):
    return f"""# AFE Lite nRF52811 Application Memory Map

| Reference Flash region | Start | End (exclusive) |
|---|---:|---:|
| MBR and S112 | 0x00000 | {APP_START:#07x} |
| Linked AFE Lite App | {APP_START:#07x} | {memory['app_flash_end_exclusive']:#07x} |
| Unused App area, including DFU alignment slack | {memory['app_flash_end_exclusive']:#07x} | {APP_LIMIT:#07x} |
| FDS data and GC | {APP_LIMIT:#07x} | 0x29000 |
| Bootloader window | 0x29000 | 0x2e000 |
| MBR parameters/settings backup | 0x2e000 | 0x2f000 |
| DFU settings | 0x2f000 | {FLASH:#07x} |

Application: {memory['app_flash_bytes']:,} B of {APP_LIMIT - APP_START:,} B.
Remaining: {memory['app_flash_headroom_bytes']:,} B.
Application DFU page-rounded size: {memory['page_rounded_app_bytes']:,} B.

| Linked App RAM | Bytes |
|---|---:|
| Static RAM (includes {memory['strip_ram_bytes']:,} B strip buffer) | {memory['static_ram_bytes']:,} |
| Reserved heap | {memory['heap_reserved_bytes']:,} |
| Reserved stack | {memory['stack_reserved_bytes']:,} |
| Gap between heap and stack | {memory['heap_to_stack_gap_bytes']:,} |

Installed layout and runtime RAM high-water marks still need device evidence.
"""


def build(args):
    compiler = command("arm-none-eabi-gcc", "--version").decode().splitlines()[0]
    require(re.search(r"\b12\.2\.1\b", compiler), "Use the pinned GNU Arm GCC 12.2.1")
    repo = args.upstream.resolve()
    pinned_upstream(repo)
    with tempfile.TemporaryDirectory(prefix="afe-lite-direct-") as tmp:
        source = Path(tmp) / "lite"
        stage_source(git(repo, "archive", REVISION, *APP_INPUTS), source, lite=True)
        elf = compile_application(source, lite=True, hardware_startup=True)
        image = app_image(elf)
        memory = memory_report(elf, image, lite=True)
        require(memory["reference_single_bank_fits"], "Image exceeds the reference single-bank window")
        manifest = {
            "schema": 1, "mode": "experimental-direct-ota", "status": "Blocked",
            "profileId": PROFILE["id"], "expectedConfiguration": PROFILE["fullConfiguration"],
            "hardwareTested": False, "gattVersionAfterUpdate": AFE_GATT_VERSION,
            "upstreamTag": TAG, "upstreamRevision": REVISION, "sdk": SDK.name, "compiler": compiler,
            "applicationSha256": sha(image), "elfSha256": sha(elf.read_bytes()),
            "expectedDfu": EXPECTED_DFU, "memory": memory,
            "reference": reference_report(repo, source),
            "deviceSignature": "unverified", "signedZipIncluded": False,
        }
        files = {
            "manifest.json": encoded_json(manifest),
            "APPLICATION_MEMORY_MAP.md": memory_map(memory).encode(),
            "EXPERIMENTAL_DIRECT_OTA.md": (FIRMWARE / "docs/EXPERIMENTAL_DIRECT_OTA.md").read_bytes(),
        }
        if args.keep_elf:
            files[IMAGE] = elf.read_bytes()
        write_bundle(args.output, files)
    return manifest


def prepare(args, record):
    require(args.accept_permanent_loss, "請明確確認單銀行中斷可能造成永久損壞")
    board, boot, key = check_target(record, args.public_key)
    # Signature policy evidence must refer to this exact installed bootloader.
    trust = boot.get("signature_verification")
    require(isinstance(trust, dict) and referenced(trust) and
            trust.get("bootloader_sha256") == boot["sha256"] and trust.get("enforced") is True,
            "缺少此 Bootloader 雜湊對應的簽章執行證據")
    require(boot["hardware_version"] == EXPECTED_DFU["hardwareVersion"], "實機 hardware version 與 52 不符")
    wanted_version = EXPECTED_DFU["applicationVersion"]
    require(version_allowed(wanted_version, boot["installed_dfu_version"], boot),
            "目標 DFU application version 不符合實機版本規則")

    elf = args.build / IMAGE
    build_manifest = json.loads(read_bounded(args.build / "manifest.json", 65536), object_pairs_hook=unique_json)
    require(isinstance(build_manifest, dict) and build_manifest.get("mode") == "experimental-direct-ota" and
            build_manifest.get("profileId") == PROFILE["id"] and build_manifest.get("expectedDfu") == EXPECTED_DFU,
            "構建報告與 AFE Lite 的 DFU 目標不符")
    image = app_image(elf, flash_limit=min(APP_LIMIT, boot["address"] - boot["preserved_bytes"]))
    require(sha(image) == build_manifest.get("applicationSha256") and
            sha(read_bounded(elf, 8 * 1024 * 1024)) == build_manifest.get("elfSha256"),
            "ARM ELF 映像與構建報告的 SHA-256 不符")
    transfer = bank_space(len(image), boot["installed_app_bytes"], boot)

    candidate = load_package(args.candidate)
    require(sha(candidate.archive) == args.candidate_sha256.lower(), "候選 ZIP 的 SHA-256 與簽署者提供值不符")
    require(candidate.sd_req == (FWID,) and candidate.firmware_version == wanted_version,
            "候選 ZIP 的 SoftDevice 需求或 DFU application version 不符")
    check_package(candidate, boot, key)
    require(candidate.image == image, "已簽署的 BIN 與構建的 ARM 映像不同")
    flash_end = boot["address"] - boot["preserved_bytes"]
    manifest = {
        "schema": 1, "mode": "experimental-direct-ota", "status": "Experimental",
        "hardwareTested": False, "profileId": PROFILE["id"], "boardRevision": board["revision"],
        "configuration": board["configuration"].upper(), "bootloaderSha256": boot["sha256"],
        "signerSha256": key_fingerprint(key), "deviceSignature": "verified-against-documented-installed-key",
        "signatureEvidence": trust["reference"],
        "installedDfuApplicationVersion": boot["installed_dfu_version"],
        "applicationRegion": {"start": APP_START, "limit": flash_end, "bytesFreeAfterUpdate": flash_end - APP_START - len(image)},
        "dfuBank": transfer, "applicationBytesRoundedToPage": (len(image) + PAGE - 1) // PAGE * PAGE,
        "permanentLossAccepted": True, "packageName": DIRECT_NAME, "dfu": package_details(candidate, key),
    }
    write_bundle(args.output, {DIRECT_NAME: candidate.archive, "manifest.json": encoded_json(manifest)})
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    compile_parser = actions.add_parser("build", help="compile AFE Lite and export its memory and target report")
    compile_parser.add_argument("--upstream", type=Path, default=FIRMWARE / "build/upstream-v19")
    compile_parser.add_argument("--keep-elf", action="store_true")
    qualify = actions.add_parser("prepare", help="export an already trusted signed ZIP for an untested device")
    qualify.add_argument("--evidence", type=Path, default=DEFAULT_EVIDENCE)
    qualify.add_argument("--build", type=Path, required=True)
    qualify.add_argument("--candidate", type=Path, required=True)
    qualify.add_argument("--candidate-sha256", required=True)
    qualify.add_argument("--public-key", type=Path, required=True)
    qualify.add_argument("--accept-permanent-loss", action="store_true")
    for entry in (compile_parser, qualify):
        entry.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.action == "build":
            result = build(args)
        else:
            result = prepare(args, read_evidence(args.evidence))
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(json.dumps({"status": "Blocked" if args.action == "prepare" else "Error",
                          "reason": str(error)}, ensure_ascii=False), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
