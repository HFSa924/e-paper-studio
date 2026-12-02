"""Build and verify offline-only Nordic Secure DFU packages for the v1.9 reference."""

import argparse
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from nordic import key_fingerprint, load_package, load_public_key, require
from release import (
    APP_LIMIT, APP_START, FIRMWARE, FLASH, FWID, PAGE, PROFILE, PUBLIC_REFERENCE_KEY, app_image, sha,
    validate_vectors, write_outputs,
)

sys.path.insert(0, str(FIRMWARE))
from compile_arm import SDK, compile_application

OTA = Path(__file__).resolve().parent
TAG = "v1.9"
REVISION = PROFILE["upstream"]["legacyRevision"]
UPSTREAM = "https://github.com/tsl0922/EPD-nRF5.git"
NRFUTIL_SHA256 = "f45cf2f552d2ccbe5dc045a1e0725415d7e65c7ebd813ad4555f21c448cf8065"
TEST_HARDWARE, TEST_SD = 0x7FFFFFFE, 0xFFFD
RAM_START = 0x200022D8
PUBLIC_KEY_FILE = "experimental-public.pem"
CANDIDATES = {
    "upstream": ("EPD-nRF5-v1.9-nRF52811-upstream-ota-EXPERIMENTAL.zip", 0x19),
    "lite": ("AFE-Lite-nRF52811-SSD1619-ota-EXPERIMENTAL.zip", 0x1B),
}
APP_INPUTS = (str(SDK), "GUI", "EPD", "Keil", "main.c", "main.h", "LICENSE")
AFE_HEADERS = ("time_engine.h", "profile.h", "lifetime.h", "picture_upload.h")
BL_PATH = "tools/bootloader/bl_nrf52811_xxaa_s112.hex"
SD_PATH = SDK / "components/softdevice/s112/hex/s112_nrf52_7.3.0_softdevice.hex"


def command(*args, cwd=None):
    return subprocess.check_output(args, cwd=cwd, timeout=180)


def git(repository, *args):
    return command("git", "-C", repository, *args)


def pinned_upstream(repository):
    if not repository.exists():
        repository.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "--quiet", "--depth", "1", "--branch", TAG,
                        "--no-checkout", UPSTREAM, repository], check=True, timeout=180)
    try:
        resolved = git(repository, "rev-parse", "--verify", f"refs/tags/{TAG}^{{commit}}").decode().strip()
    except subprocess.CalledProcessError:
        git(repository, "fetch", "--no-tags", UPSTREAM, f"refs/tags/{TAG}:refs/tags/{TAG}")
        resolved = git(repository, "rev-parse", f"refs/tags/{TAG}^{{commit}}").decode().strip()
    require(resolved == REVISION, "v1.9 tag differed from the pinned upstream commit")


def stage_source(archive, source, lite):
    source.mkdir()
    with tarfile.open(fileobj=io.BytesIO(archive)) as upstream:
        # Debian 12 ships Python 3.11 without the extraction filter API.
        members = upstream.getmembers()
        require(all((item.isfile() or item.isdir()) and not item.name.startswith("/") and
                    ".." not in PurePosixPath(item.name).parts for item in members), "Unexpected upstream archive path")
        upstream.extractall(source, members)
    if not lite:
        return
    shutil.copytree(FIRMWARE / "device", source, dirs_exist_ok=True)
    for name in AFE_HEADERS:
        shutil.copy2(FIRMWARE / "core" / name, source / name)
    command(sys.executable, FIRMWARE / "hardware_profiles/generate.py", source / "hardware_profile.h")
    for patch in (FIRMWARE / "sdk-config.patch", OTA / "lite-ssd1619.patch"):
        command("patch", "--batch", "--forward", "--fuzz=0", "-p1", "-i", patch, cwd=source)


def hex_records(body):
    """Read Intel HEX without accepting ambiguous addresses or trailing records."""
    records, base, eof = {}, 0, False
    for row in body.decode("ascii").splitlines():
        require(not eof and re.fullmatch(r":[0-9a-fA-F]{10,520}", row) and len(row) % 2 == 1,
                "Malformed Intel HEX line or data after EOF")
        data = bytes.fromhex(row[1:])
        length, offset, kind = data[0], int.from_bytes(data[1:3], "big"), data[3]
        require(len(data) == length + 5 and sum(data) % 256 == 0, "Invalid reference Intel HEX checksum")
        if kind == 0:
            require(offset + length <= 0x10000, "Intel HEX data crosses a record address window")
            for index, value in enumerate(data[4:-1]):
                address = base + offset + index
                require(address not in records, "Overlapping reference HEX data")
                records[address] = value
        elif kind == 1:
            require(length == 0 and offset == 0, "Invalid Intel HEX EOF")
            eof = True
        elif kind in (2, 4):
            require(length == 2 and offset == 0, "Invalid reference Intel HEX address")
            base = int.from_bytes(data[4:6], "big") << (4 if kind == 2 else 16)
        else:
            require(kind in (3, 5) and length == 4 and offset == 0, "Invalid Intel HEX start-address record")
    require(eof, "Missing Intel HEX EOF")
    return records


def reference_report(repository, source):
    sd_hex = (source / SD_PATH).read_bytes()
    bl_hex = git(repository, "show", f"{REVISION}:{BL_PATH}")
    sd, bl = hex_records(sd_hex), hex_records(bl_hex)
    require(int.from_bytes(bytes(sd[address] for address in (0x300C, 0x300D)), "little") == FWID,
            "Unexpected S112 firmware identifier")
    flash_addresses = [address for address in bl if address < FLASH]
    bl_start, bl_end = min(flash_addresses), max(flash_addresses) + 1
    require(bl_start == APP_LIMIT + 2 * PAGE and bl_end <= FLASH - 2 * PAGE, "Reference bootloader layout changed")
    bl_image = bytes(bl.get(address, 0xFF) for address in range(bl_start, bl_end))
    code = (source / SDK / "dfu/dfu_public_key.c").read_text().split("pk[64] =", 1)[1]
    raw = bytes(int(part, 16) for part in re.findall(r"0x[0-9a-fA-F]{2}", code))
    require(len(raw) == 64, "Unexpected reference key length")
    point = b"\x04" + raw[:32][::-1] + raw[32:][::-1]
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    require(key_fingerprint(key) == PUBLIC_REFERENCE_KEY, "Unexpected reference source key")
    # Derive the public identity only. The upstream material is never used for package signing.
    upstream_public = serialization.load_pem_private_key(
        git(repository, "show", f"{REVISION}:tools/priv.pem"), password=None).public_key()
    require(isinstance(upstream_public, ec.EllipticCurvePublicKey), "Unexpected reference key type")
    dfu = source / SDK / "components/libraries/bootloader/dfu"
    validation = (dfu / "nrf_dfu_validation.c").read_text()
    prevalidate = validation.split("nrf_dfu_result_t nrf_dfu_validation_prevalidate(void)", 1)[1]
    prevalidate = prevalidate.split("nrf_dfu_result_t nrf_dfu_validation_init_cmd_execute", 1)[0]
    active_code = re.sub(r"//[^\n]*|/\*.*?\*/", "", prevalidate, flags=re.DOTALL)
    config = (source / SDK / "dfu/sdk_config.h").read_text()
    return {
        "bootloader_sha256": sha(bl_hex),
        "bootloader_flash_bytes": len(flash_addresses),
        "bootloader_flash_start": bl_start,
        "bootloader_flash_end_exclusive": bl_end,
        "bootloader_uicr_data_bytes": len(bl) - len(flash_addresses),
        "softdevice_sha256": sha(sd_hex),
        "softdevice_flash_bytes": len(sd),
        "softdevice_fwid": FWID,
        "hardware_version": 52,
        "reference_source_key_spki_sha256": key_fingerprint(key),
        "published_material_public_key_spki_sha256": key_fingerprint(upstream_public),
        "published_material_matches_source_key": key_fingerprint(upstream_public) == key_fingerprint(key),
        "source_key_found_contiguously_in_hex": any(pattern in bl_image for pattern in (raw, point[1:])),
        "sdk_config_requires_signed_updates": bool(re.search(r"^#define NRF_DFU_REQUIRE_SIGNED_APP_UPDATE 1$", config, re.M)),
        "source_init_signature_check_called": "nrf_dfu_validation_signature_check(" in active_code,
        "source_version_check_called": "nrf_dfu_ver_validation_check(" in active_code,
        "device_bootloader_identity": "unverified",
        "reference_fds_start": APP_LIMIT,
        "reference_mbr_params": FLASH - 2 * PAGE,
        "reference_dfu_settings": FLASH - PAGE,
    }


def memory_report(elf, image, lite):
    symbols = {}
    for line in command("arm-none-eabi-nm", "-S", "--defined-only", elf).decode().splitlines():
        fields = line.split()
        if len(fields) >= 3:
            symbols[fields[-1]] = (int(fields[0], 16), int(fields[1], 16) if len(fields) == 4 else 0)
    heap_base, heap_top, stack_base, stack_top = (
        symbols[name][0] for name in ("__HeapBase", "__HeapLimit", "__StackLimit", "__StackTop")
    )
    require(RAM_START < heap_base <= heap_top <= stack_base <= stack_top == 0x20006000, "Application RAM over budget")
    strip_bytes = symbols.get("strip_buffer", (0, 0))[1]
    if lite:
        require(strip_bytes == 1600 and not any("epd_uc" in name or "epd_jd" in name or "epd_ssd1677" in name
                                               for name in symbols), "Lite target has an unexpected strip buffer or driver")
    image_end = APP_START + len(image)
    rounded = (len(image) + PAGE - 1) // PAGE * PAGE
    available = APP_LIMIT - APP_START
    return {
        "app_flash_bytes": len(image),
        "app_flash_start": APP_START,
        "app_flash_end_exclusive": image_end,
        "app_flash_limit": APP_LIMIT,
        "app_flash_headroom_bytes": available - len(image),
        "reference_fds_overlap_bytes": max(0, min(image_end, APP_LIMIT + 2 * PAGE) - APP_LIMIT),
        "reference_bootloader_overlap_bytes": max(0, image_end - APP_LIMIT - 2 * PAGE),
        "page_rounded_app_bytes": rounded,
        "reference_single_bank_fits": rounded <= available,
        "max_existing_app_bytes_for_reference_dual_bank": available - rounded if rounded <= available else None,
        "sd_ram_reserved_bytes": RAM_START - 0x20000000,
        "app_ram_bytes": stack_top - RAM_START,
        "static_ram_bytes": heap_base - RAM_START,
        "heap_reserved_bytes": heap_top - heap_base,
        "stack_reserved_bytes": stack_top - stack_base,
        "heap_to_stack_gap_bytes": stack_base - heap_top,
        "strip_ram_bytes": strip_bytes,
        "font_flash_bytes": sum(size for name, (_, size) in symbols.items()
                                if name.startswith(("u8g2_font_wqy", "u8g2_font_helv")) or
                                name in {"info_ascii", "info_chars", "info_descenders"}),
    }


def package_details(package, key):
    with zipfile.ZipFile(io.BytesIO(package.archive)) as archive:
        entry = json.loads(archive.read("manifest.json"))["manifest"]["application"]
        init_packet = archive.read(entry["dat_file"])
    return {
        **package.report(key), "p256_public_key_spki_sha256": key_fingerprint(key),
        "dat_sha256": sha(init_packet), "dat_bytes": len(init_packet), "zip_members": entry,
    }


def verify_candidate(path, key, version):
    package = load_package(path)
    require(package.hardware_version == TEST_HARDWARE and package.sd_req == (TEST_SD,) and
            package.firmware_version == version and not package.debug and package.boot_validation == 1,
            "Package does not have the expected offline-only DFU metadata")
    require(key_fingerprint(key) != PUBLIC_REFERENCE_KEY, "A separate experimental key is required")
    validate_vectors(package.image)
    return package, package_details(package, key)


def package_image(tool, elf, output, signer, key, version, memory_image):
    ihex, raw = elf.with_suffix(".hex"), elf.with_suffix(".bin")
    command("arm-none-eabi-objcopy", "-O", "ihex", elf, ihex)
    command("arm-none-eabi-objcopy", "-O", "binary", "--gap-fill=0xff", elf, raw)
    require(raw.read_bytes() == memory_image, "objcopy BIN differs from ARM ELF load segments")
    command(tool, "pkg", "generate", "--application", ihex, "--key-file", signer,
            "--hw-version", str(TEST_HARDWARE), "--sd-req", hex(TEST_SD),
            "--application-version", str(version), "--app-boot-validation", "VALIDATE_GENERATED_CRC", output)
    # Independent checks of container, InitCommand fields, application hash and P-256 signature.
    package, report = verify_candidate(output, key, version)
    require(package.image == memory_image, "Nordic BIN differs from the checked ARM image")
    return package.archive, report


def markdown_budget(report):
    lines = [
        "# v1.9 / AFE Lite Flash、RAM 與 DFU 量測", "",
        "位址採固定上游的參考分區。實機 Bootloader、FDS 配置及 RAM 高水位待核實。", "",
        "|量測（bytes，另有標示除外）|Upstream v1.9|AFE Lite|",
        "|---|---:|---:|",
    ]
    labels = {
        "app_flash_start": "Application 起點（hex）",
        "app_flash_end_exclusive": "Application 結束（不含，hex）",
        "app_flash_bytes": "ARM Application 實際 BIN",
        "app_flash_headroom_bytes": "保留 FDS 後的 Flash 餘量",
        "reference_fds_overlap_bytes": "與參考 FDS 重疊",
        "reference_bootloader_overlap_bytes": "與參考 Bootloader 重疊",
        "page_rounded_app_bytes": "DFU 4 KiB 對齊後",
        "max_existing_app_bytes_for_reference_dual_bank": "可用雙 bank 的最大既有映像",
        "app_ram_bytes": "Application RAM 窗口",
        "static_ram_bytes": "靜態 RAM（含分帶及對齊）",
        "heap_reserved_bytes": "Heap 預留",
        "stack_reserved_bytes": "Stack 預留",
        "heap_to_stack_gap_bytes": "Heap 與 stack 之間餘量",
        "strip_ram_bytes": "分帶緩衝（已計入靜態 RAM）",
        "font_flash_bytes": "字型資料（已計入 Flash）",
    }
    for field, label in labels.items():
        values = [item["memory"][field] for item in report["candidates"]]
        rendered = ["—" if value is None else hex(value) if label.endswith("hex）") else str(value) for value in values]
        lines.append(f"|{label}|{'|'.join(rendered)}|")
    lines.extend(["", "參考 App 視窗 57,344 bytes。MBR／S112 預留 102,400 bytes，SoftDevice RAM 預留 8,920 bytes。"
                  "FDS 預留 8,192 bytes，Bootloader 視窗 20,480 bytes，MBR 參數與 DFU settings 各佔一頁。", ""])
    return "\n".join(lines)


def encoded_json(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode()


def studio_catalog(report):
    entries = []
    for item in report["candidates"]:
        memory, dfu = item["memory"], item["dfu"]
        entries.append({
            "variant": item["variant"], "name": item["name"], "sha256": dfu["archive_sha256"],
            "bytes": dfu["archive_bytes"], "appBytes": memory["app_flash_bytes"],
            "appHeadroomBytes": memory["app_flash_headroom_bytes"],
            "maxExistingAppBytesForDualBank": memory["max_existing_app_bytes_for_reference_dual_bank"],
            "packageType": "application-only", "signature": "ephemeral-p256-verified",
        })
    return {"schema": 1, "status": "Experimental", "profileId": PROFILE["id"],
            "upstreamRevision": REVISION, "candidates": entries}


def build(args):
    tool = args.nrfutil.resolve()
    require(sha(tool.read_bytes()) == NRFUTIL_SHA256 and b"6.1.7" in command(tool, "version"),
            "Use the checksum-pinned Linux release of Nordic pc-nrfutil 6.1.7")
    compiler = command("arm-none-eabi-gcc", "--version").decode().splitlines()[0]
    require(re.search(r"\b12\.2\.1\b", compiler), "Use the pinned GNU Arm GCC 12.2.1")
    repo = args.upstream.resolve()
    pinned_upstream(repo)
    archive = git(repo, "archive", REVISION, *APP_INPUTS)
    artifact_files = {}
    builds = []
    private = ec.generate_private_key(ec.SECP256R1())
    key = private.public_key()
    public_pem = key.public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    with tempfile.TemporaryDirectory(prefix="epaper-ota-offline-") as temporary:
        work = Path(temporary)
        signing_key = work / "ephemeral.pem"
        signing_key.write_bytes(private.private_bytes(serialization.Encoding.PEM,
                                serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()))
        for variant, (name, version) in CANDIDATES.items():
            lite = variant == "lite"
            source = work / variant
            print(f"Building {variant} from {REVISION}", flush=True)
            stage_source(archive, source, lite)
            elf = compile_application(source, lite=lite, reference_layout=not lite, hardware_startup=True)
            # Only the stock reference analysis may include out-of-budget segments.
            image = app_image(elf, flash_limit=APP_LIMIT if lite else FLASH - 2 * PAGE)
            memory = memory_report(elf, image, lite)
            artifact_files[name], dfu = package_image(tool, elf, work / name, signing_key, key, version, image)
            builds.append({
                "variant": variant, "name": name, "elf_sha256": sha(elf.read_bytes()), "memory": memory,
                "dfu": dfu, "status": "Experimental", "deployment_ready": False,
            })
        reference = reference_report(repo, work / "upstream")
    report = {
        "schema": 1, "status": "Experimental", "deployment_ready": False, "upstream_tag": TAG, "upstream_revision": REVISION,
        "sdk": SDK.name, "compiler": compiler, "binutils": command("arm-none-eabi-objcopy", "--version").decode().splitlines()[0],
        "nrfutil": "6.1.7", "nrfutil_sha256": NRFUTIL_SHA256, "configuration": PROFILE["fullConfiguration"],
        "reference": reference, "candidates": builds,
    }
    artifact_files.update({
        PUBLIC_KEY_FILE: public_pem, "analysis.json": encoded_json(report),
        "candidates.json": encoded_json(studio_catalog(report)),
        "MEMORY_BUDGET.md": markdown_budget(report).encode(),
        "COMPATIBILITY.md": (FIRMWARE / "docs/UPSTREAM_OTA_COMPATIBILITY.md").read_bytes(),
        "RECOVERY_GUIDE.md": (FIRMWARE / "docs/OTA_IPHONE_AND_RECOVERY.md").read_bytes(),
    })
    artifact_files["SHA256SUMS"] = "".join(f"{sha(body)}  {name}\n" for name, body in artifact_files.items()).encode()
    write_outputs(args.output, artifact_files)
    print(args.output / "analysis.json")


def inspect_bundle(args):
    bundle = args.bundle
    key = load_public_key((bundle / PUBLIC_KEY_FILE).read_bytes())
    report = json.loads((bundle / "analysis.json").read_text())
    require(report.get("status") == "Experimental" and report.get("deployment_ready") is False,
            "Expected an offline verification bundle")
    for record, (variant, (name, version)) in zip(report["candidates"], CANDIDATES.items(), strict=True):
        require(record["variant"] == variant and record["name"] == name, "Candidate metadata differs")
        package, dfu = verify_candidate(bundle / name, key, version)
        require(dfu == record["dfu"] and len(package.image) == record["memory"]["app_flash_bytes"],
                "Candidate fingerprint or checked metadata differs from analysis.json")
        print(f"{name}: {dfu['archive_sha256']} · P-256 verified · Experimental")
    require(json.loads((bundle / "candidates.json").read_text()) == studio_catalog(report),
            "Studio candidate catalog does not match the checked packages")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    build_parser = actions.add_parser("build")
    build_parser.add_argument("--upstream", type=Path, default=FIRMWARE / "build/upstream-v19")
    build_parser.add_argument("--nrfutil", type=Path, required=True)
    build_parser.add_argument("--output", type=Path, required=True)
    verify_parser = actions.add_parser("verify")
    verify_parser.add_argument("bundle", type=Path)
    args = parser.parse_args()
    try:
        (build if args.action == "build" else inspect_bundle)(args)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
