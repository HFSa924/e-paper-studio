"""Local build, validation and promotion for application-only Nordic DFU."""

import argparse
import hashlib
import json
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from nordic import (
    DfuError, key_fingerprint, load_package, load_public_key, read_bounded, require, unique_json, verify,
)

FIRMWARE = Path(__file__).resolve().parents[1]
PROFILE = json.loads((FIRMWARE / "hardware_profiles/nrf52811-ssd1619-bwr.json").read_text())
APPLICATION = FIRMWARE / "build/arm/research.elf"
DEFAULT_EVIDENCE = Path(__file__).with_name("evidence.json")
PAGE = 4096
APP_START, APP_LIMIT = 0x19000, 0x27000
FLASH, RAM = 192 * 1024, 24 * 1024
FWID, FDS_BYTES = 0x126, 2 * PAGE
CURRENT_RELEASE = "0.1.1"
AFE_GATT_VERSION = 0x1B
UPDATE_NAME = "AFE_nRF52811_SSD1619_OTA.zip"
RECOVERY_NAME = "Stock_nRF52811_SSD1619_Recovery.zip"
PUBLIC_REFERENCE_KEY = "31f25affc1129339ba1a04ae5c000ba61a0cb34acd45e9b56f5dbea6ddf088bf"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def uint(value):
    return type(value) is int and 0 <= value <= 0xFFFFFFFF


def referenced(record):
    return isinstance(record.get("reference"), str) and bool(record["reference"].strip())


def read_evidence(path):
    record = json.loads(read_bounded(path, 32768), object_pairs_hook=unique_json)
    require(isinstance(record, dict) and record.get("schema") == 1, "Unknown DFU evidence schema")
    for field in ("board", "bootloader", "recovery", "qualification"):
        require(record.get(field) is None or isinstance(record[field], dict), f"Invalid evidence section: {field}")
    return record


def app_image(elf, *, flash_limit=APP_LIMIT):
    """Read ARM ELF LOAD segments into memory without writing a HEX or BIN."""
    binary = read_bounded(elf, 8 * 1024 * 1024)
    require(len(binary) >= 52 and binary[:7] == b"\x7fELF\x01\x01\x01", "Expected little-endian ELF32")
    header = struct.unpack_from("<HHIIIIIHHHHHH", binary, 16)
    kind, machine, revision, entry, start, _, _, _, size, count, *_ = header
    require((kind, machine, revision) == (2, 40, 1) and size == 32 and
            0 < count <= 32 and start + count * size <= len(binary), "Invalid ARM executable program headers")
    segments = []
    for offset in range(start, start + count * size, size):
        typ, source, _, address, length, memory, _, _ = struct.unpack_from("<8I", binary, offset)
        if typ != 1 or not length:
            continue
        require(source + length <= len(binary) and length <= memory and
                APP_START <= address < address + length <= flash_limit, "ELF load bytes outside the allowed app region")
        segments.append((address, binary[source:source + length]))
    require(segments and min(address for address, _ in segments) == APP_START, "Missing application vector table")
    result = bytearray()
    for address, data in sorted(segments):
        gap = address - (APP_START + len(result))
        require(gap >= 0, "Overlapping application LOAD segments")
        result.extend(b"\xff" * gap)
        result.extend(data)
    validate_vectors(result)
    require(struct.unpack_from("<I", result, 4)[0] == entry, "ELF entry does not match the application reset vector")
    return bytes(result)


def validate_vectors(image):
    require(len(image) >= 8, "Missing application vectors")
    stack, reset = struct.unpack_from("<II", image)
    require(0x200022D8 < stack <= 0x20000000 + RAM and stack % 8 == 0 and reset & 1 and
            APP_START <= (reset & ~1) < APP_START + len(image), "Application vectors do not match the nRF52811 link map")


def version_allowed(new, installed, boot):
    if not boot["prevent_downgrade"]:
        return True
    return new > installed or (new == installed and boot["accept_same_version"])


def bank_space(size, installed_size, boot):
    available = boot["address"] - boot["preserved_bytes"] - APP_START
    used_pages = ((installed_size + PAGE - 1) // PAGE) * PAGE
    require(size <= available, "Application exceeds the installed app/DFU partition")
    dual = size <= available - used_pages
    policy = boot["bank_policy"]
    require(dual or policy != "dual-only", "Installed bootloader requires dual bank and the image does not fit")
    return "dual" if dual and policy != "single-only" else "single"


def check_target(record, key_path):
    board, boot = record.get("board"), record.get("bootloader")
    require(board and referenced(board), "缺少實機 FICR、PCB 及面板的核實紀錄")
    require(boot and referenced(boot), "缺少已安裝 Bootloader、SoftDevice、Flash 分區及驗證規則")
    require(board.get("profile") == PROFILE["id"] and board.get("part") == "52811" and
            isinstance(board.get("revision"), str) and bool(board["revision"].strip()) and
            board.get("flash_bytes") == FLASH and board.get("ram_bytes") == RAM and
            board.get("panel") == PROFILE["panel"]["driver"] and isinstance(board.get("configuration"), str) and
            re.fullmatch(PROFILE["fullConfiguration"][:22] + r"0[012]0[0-6]", board["configuration"].upper()),
            "實機型號、面板或 13-byte Legacy 配置與這個目標不符")
    require(boot.get("softdevice") == "S112 7.3.0" and boot.get("sd_fwid") == FWID and
            boot.get("app_start") == APP_START and boot.get("ram_start") == 0x200022D8 and
            boot.get("mbr_params") == FLASH - 2 * PAGE and boot.get("settings_address") == FLASH - PAGE and
            boot.get("settings_version") in (1, 2), "實機 SoftDevice、RAM 或 settings 分區不符")
    address, preserved = boot.get("address"), boot.get("preserved_bytes")
    require(uint(address) and uint(preserved) and address % PAGE == preserved % PAGE == 0 and
            APP_START < address - preserved < address <= FLASH - 3 * PAGE and
            preserved >= FDS_BYTES and boot.get("fds_start") == address - FDS_BYTES,
            "實機 Bootloader／FDS 範圍或 DFU 保留區不符")
    require(boot.get("signed_updates") is True, "未證實已安裝 Bootloader 強制驗證 DFU 簽章")
    require(boot.get("public_key_sha256") != PUBLIC_REFERENCE_KEY, "上游參考金鑰的私鑰已公開")
    require(digest(boot.get("sha256")) and digest(boot.get("public_key_sha256")) and
            type(boot.get("signed_boot")) is bool and type(boot.get("prevent_downgrade")) is bool and
            type(boot.get("accept_same_version")) is bool and uint(boot.get("hardware_version")) and
            uint(boot.get("installed_dfu_version")) and uint(boot.get("installed_app_bytes")) and
            8 <= boot["installed_app_bytes"] <= address - preserved - APP_START and
            boot.get("bank_policy") in ("dual-only", "single-only", "single-fallback"),
            "缺少可信的簽署、應用版本、銀行模式或可驗證的 Bootloader 身分")
    require(key_path, "缺少設備信任的公開金鑰")
    key = load_public_key(read_bounded(key_path, 8192))
    require(key_fingerprint(key) == boot["public_key_sha256"], "公開金鑰指紋與實機證據不符")
    return board, boot, key


def check_evidence(record, recovery_path, key_path, image, version):
    board, boot, key = check_target(record, key_path)
    approved = record.get("recovery")
    require(approved and referenced(approved), "缺少相同組合的原廠恢復與中斷測試紀錄")
    require(approved.get("gatt_version") == PROFILE["legacyVersion"] and
            approved.get("bootloader_sha256") == boot["sha256"] and digest(approved.get("archive_sha256")) and
            approved.get("preserved_fds_verified") is True,
            "恢復驗證必須對應此 Bootloader 並核對原廠 0x19 與 FDS")
    require(recovery_path, "請提供已驗證的原廠恢復 ZIP")
    recovery = load_package(recovery_path)
    require(sha(recovery.archive) == approved["archive_sha256"], "恢復 ZIP 指紋與實機紀錄不符")
    check_package(recovery, boot, key)
    require(uint(version) and version_allowed(version, boot["installed_dfu_version"], boot),
            "AFE 的 DFU 版本不符合已安裝 Bootloader 的升級政策")
    require(version_allowed(recovery.firmware_version, version, boot),
            "恢復 ZIP 的 DFU 版本會被升級後的 Bootloader 拒絕")
    transfer = bank_space(len(image), boot["installed_app_bytes"], boot)
    rollback = bank_space(len(recovery.image), len(image), boot)
    if "single" in (transfer, rollback):
        require(approved.get("interrupted_single_bank_verified") is True,
                "單銀行會先移除舊應用程式。缺少相同硬件的中斷恢復驗證")
    return board, boot, recovery, key, transfer, rollback


def check_package(package, boot, public_key):
    require(not package.debug and package.hardware_version == boot["hardware_version"] and
            FWID in package.sd_req and 0 not in package.sd_req and
            package.boot_validation in ((3,) if boot["signed_boot"] else (1, 2, 3)),
            "DFU init 的硬件版本、SoftDevice、debug 或啟動驗證條件不合")
    validate_vectors(package.image)
    verify(package, public_key)


def run(command):
    result = subprocess.run(command, capture_output=True, text=True, timeout=120)
    require(result.returncode == 0, f"{Path(command[0]).name} exited with status {result.returncode}")
    return result.stdout.strip()


def stage(args, image, boot, key):
    """Allow a private lab package only after board, signing and recovery checks."""
    from cryptography.hazmat.primitives import serialization

    require(args.signing_key, "A licensed signer must provide its local private key")
    key_path = args.signing_key.resolve()
    require(not key_path.is_relative_to(FIRMWARE.parent), "Keep signing keys outside the repository")
    try:
        private = serialization.load_pem_private_key(read_bounded(key_path, 8192), password=None)
    except (TypeError, ValueError) as error:
        raise DfuError("Expected a local pc-nrfutil compatible signing key") from error
    require(key_fingerprint(private.public_key()) == key_fingerprint(key), "Signing key does not match the trusted device key")
    require(re.search(r"\b6\.1\.7\b", run([args.nrfutil, "version"])), "Expected Nordic pc-nrfutil 6.1.7")
    with tempfile.TemporaryDirectory(prefix="afe-dfu-") as work:
        src = Path(work) / "afe_application"
        ihex, raw = src.with_suffix(".hex"), src.with_suffix(".bin")
        run(["arm-none-eabi-objcopy", "-O", "ihex", str(args.elf), str(ihex)])
        run(["arm-none-eabi-objcopy", "-O", "binary", "--gap-fill=0xff", str(args.elf), str(raw)])
        require(raw.read_bytes() == image, "objcopy BIN differs from the checked ELF load image")
        candidate = Path(work) / "candidate-application.zip"
        boot_validation = "VALIDATE_ECDSA_P256_SHA256" if boot["signed_boot"] else "VALIDATE_GENERATED_CRC"
        run([args.nrfutil, "pkg", "generate", "--application", str(ihex), "--key-file", str(key_path),
             "--hw-version", str(boot["hardware_version"]), "--sd-req", hex(FWID),
             "--application-version", str(args.app_version), "--app-boot-validation", boot_validation, str(candidate)])
        package = load_package(candidate)
        check_package(package, boot, key)
        require(package.image == image and package.firmware_version == args.app_version,
                "Signed candidate is different from the checked ELF or version")
        write_outputs(args.output, {candidate.name: package.archive})
        return {"status": "lab-only", "candidate": package.report(key)}


def write_outputs(destination, files):
    destination.mkdir(exist_ok=False)
    try:
        for name, body in files.items():
            (destination / name).write_bytes(body)
    except OSError:
        for name in files:
            (destination / name).unlink(missing_ok=True)
        destination.rmdir()
        raise


def promote(args, record, image, board, boot, recovery, key, transfer, rollback):
    require(args.candidate, "Promotion requires the exact lab-tested candidate ZIP")
    candidate = load_package(args.candidate)
    check_package(candidate, boot, key)
    require(candidate.image == image and candidate.firmware_version == args.app_version,
            "Tested candidate differs from the checked ELF or version")
    lab = record.get("qualification") or {}
    require(referenced(lab) and lab.get("bootloader_sha256") == boot["sha256"] and
            lab.get("candidate_archive_sha256") == sha(candidate.archive) and
            lab.get("recovery_archive_sha256") == sha(recovery.archive) and
            lab.get("upgrade_recovery_and_afe_regression_passed") is True,
            "缺少此候選 ZIP、恢復 ZIP 與相同硬件的升級及回歸驗證")
    packages = [
        {"role": "application", "name": UPDATE_NAME, "sha256": sha(candidate.archive), "bytes": len(candidate.archive)},
        {"role": "recovery", "name": RECOVERY_NAME, "sha256": sha(recovery.archive), "bytes": len(recovery.archive)},
    ]
    manifest = {
        "schema": 1, "profileId": PROFILE["id"], "status": "Deployment-ready", "version": CURRENT_RELEASE,
        "boardRevision": board["revision"], "configurationPrefix": PROFILE["fullConfiguration"][:22],
        "stockGattVersion": PROFILE["legacyVersion"], "afeGattVersion": AFE_GATT_VERSION,
        "bootloaderSha256": boot["sha256"], "signerSha256": key_fingerprint(key),
        "softDeviceFwid": FWID, "hardwareVersion": boot["hardware_version"],
        "applicationVersion": candidate.firmware_version, "recoveryVersion": recovery.firmware_version,
        "applicationSha256": sha(candidate.image), "tested": True, "packages": packages,
    }
    compatibility = (
        "# 相容性報告\n\n"
        f"板版 {board['revision']} · {PROFILE['panel']['driver']} · S112 7.3.0 (0x126)\n\n"
        f"DFU 升級使用 {transfer} bank。恢復使用 {rollback} bank。\n\n"
        f"- Board evidence — {board['reference']}\n- Bootloader evidence — {boot['reference']}\n"
        f"- Recovery evidence — {record['recovery']['reference']}\n- Qualification — {lab['reference']}\n"
    )
    write_outputs(args.output, {
        UPDATE_NAME: candidate.archive, RECOVERY_NAME: recovery.archive,
        "manifest.json": (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode(),
        "SHA256SUMS": "".join(f"{item['sha256']}  {item['name']}\n" for item in packages).encode(),
        "COMPATIBILITY.md": compatibility.encode(),
    })
    return manifest


def research(elf):
    image = app_image(elf)
    return {"status": "Research only — not an installation artifact", "elf_sha256": sha(Path(elf).read_bytes()),
            "application_sha256": sha(image), "application_bytes": len(image),
            "application_start": hex(APP_START), "application_limit": hex(APP_LIMIT),
            "candidate_remaining_bytes": APP_LIMIT - APP_START - len(image),
            "candidate_dual_bank_possible_with_one_installed_page": len(image) <= APP_LIMIT - APP_START - PAGE}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("build", help="build and test the research ELF without installation files")
    commands.add_parser("report", help="report the research ELF memory footprint without exporting an image")
    inspect = commands.add_parser("inspect", help="inspect an existing application-only ZIP")
    inspect.add_argument("zip", type=Path)
    inspect.add_argument("--public-key", type=Path)
    for name in ("check", "stage", "promote"):
        command = commands.add_parser(name)
        command.add_argument("--evidence", type=Path, default=DEFAULT_EVIDENCE)
        command.add_argument("--elf", type=Path, default=APPLICATION)
        command.add_argument("--recovery", type=Path)
        command.add_argument("--public-key", type=Path)
        command.add_argument("--app-version", type=lambda value: int(value, 0))
        if name != "check":
            command.add_argument("--output", type=Path, required=True)
        if name == "stage":
            command.add_argument("--signing-key", type=Path)
            command.add_argument("--nrfutil", default="nrfutil")
        if name == "promote":
            command.add_argument("--candidate", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "build":
            subprocess.run([FIRMWARE / "build.sh"], check=True)
            subprocess.run([sys.executable, FIRMWARE / "compile_arm.py"], check=True)
        if args.command in ("build", "report"):
            result = research(APPLICATION)
        elif args.command == "inspect":
            key = load_public_key(read_bounded(args.public_key, 8192)) if args.public_key else None
            result = load_package(args.zip).report(key)
        else:
            record = read_evidence(args.evidence)
            image = app_image(args.elf)
            board, boot, recovery, key, transfer, rollback = check_evidence(
                record, args.recovery, args.public_key, image, args.app_version,
            )
            if args.command == "check":
                result = {"status": "qualified-for-lab-packaging", "upgrade_bank": transfer, "recovery_bank": rollback}
            elif args.command == "stage":
                result = stage(args, image, boot, key)
            else:
                result = promote(args, record, image, board, boot, recovery, key, transfer, rollback)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (OSError, ValueError, ImportError, subprocess.SubprocessError) as error:
        print(json.dumps({"status": "Blocked" if args.command in ("check", "stage", "promote") else "Error",
                          "reason": str(error)}, ensure_ascii=False), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
