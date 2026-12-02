"""Build and verify an owner-key SWD image and signed app-only OTA for the AFE nRF52811."""

import argparse
import binascii
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from nordic import check_signature, key_fingerprint, load_package, load_public_key, read_bounded, require, verify
from release import APP_LIMIT, APP_START, FIRMWARE, FLASH, FWID, PAGE, PROFILE, PUBLIC_REFERENCE_KEY, app_image, digest, sha, uint
from upstream_candidates import (
    APP_INPUTS, NRFUTIL_SHA256, REVISION, SD_PATH, SDK, command, compile_application, encoded_json, git, hex_records,
    memory_report, package_details, pinned_upstream, stage_source,
)
from owner_bootloader import (
    BOOT_RAM_START, BOOT_START, ECC_REVISION, HW_VERSION, MBR_PARAMS, SDK_SHA256, boot_memory, compile_bootloader,
    key_bytes, stage_ecc, stage_sdk,
)
from direct_ota import write_bundle

SETTINGS_START = FLASH - PAGE
S112_SHA256 = "b6aa6ba4c17bbb543318e5857ffd47cc90fae511823247d75a45304b7c4aa5c2"
FACTORY_VERSION = 27
BOOT_VERSION = 1
APP_HEX = "AFE-Lite-App.hex"
APP_BIN = "AFE-Lite-App.bin"
BOOT_HEX = "AFE-Owner-Bootloader.hex"
SETTINGS_HEX = "AFE-Owner-Settings.hex"
SD_HEX = "S112-7.3.0.hex"
FACTORY_HEX = "AFE-Lite-nRF52811-Owner-SWD.hex"
FACTORY_BIN = "AFE-Lite-nRF52811-Owner-SWD.bin"
OTA_ZIP = "AFE-Lite-nRF52811-Owner-OTA.zip"
PUBKEY = "owner-public.pem"
PROGRAM_FILES = (APP_HEX, APP_BIN, BOOT_HEX, SETTINGS_HEX, SD_HEX, FACTORY_HEX, FACTORY_BIN, OTA_ZIP, PUBKEY)
BUNDLE_FILES = (*PROGRAM_FILES, "manifest.json", "SWD_GUIDE.md", "LICENSE-NORDIC.txt", "LICENSE-micro-ecc.txt",
                "UPSTREAM_COPYING.txt", "FONT_LICENSE.txt")


def signing_path(path):
    result = path.expanduser().resolve()
    require(not result.is_relative_to(FIRMWARE.parent), "Keep the owner signing key outside the repository")
    return result


def generate_key(path):
    path = signing_path(path)
    key = ec.generate_private_key(ec.SECP256R1())
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as handle:
        handle.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                       serialization.NoEncryption()))
    return {"signerSha256": key_fingerprint(key.public_key())}


def owner_key(path):
    path = signing_path(path)
    require(path.is_file() and path.stat().st_mode & 0o077 == 0, "Owner private key needs private file permissions")
    private = serialization.load_pem_private_key(read_bounded(path, 8192), password=None)
    require(isinstance(private, ec.EllipticCurvePrivateKey) and isinstance(private.curve, ec.SECP256R1),
            "Use a private ECDSA P-256 key")
    key = private.public_key()
    require(key_fingerprint(key) != PUBLIC_REFERENCE_KEY, "The publicly shared upstream key is unsuitable")
    return path, key


def objcopy(source, destination, *options):
    command("arm-none-eabi-objcopy", *options, source, destination)


def check_records(records, first, end):
    require(bool(records) and len(records) == end - first and min(records) == first and max(records) == end - 1,
            "HEX does not cover the expected addresses")


def validate_vectors(image, start, end, ram_start):
    stack, pc = struct.unpack_from("<II", image)
    require(stack == 0x20006000 and stack > ram_start and (pc & 1) and start <= pc - 1 < end,
            "Reset vectors outside the expected nRF52811 map")


def pack_flash(sd, application, bootloader, settings):
    require(sd and max(sd) < APP_START and min(sd) == 0 and bytes(sd.get(x, 255) for x in (0x300C, 0x300D)) ==
            FWID.to_bytes(2, "little"), "Unexpected S112 address or FWID")
    require(APP_START + len(application) <= APP_LIMIT <= BOOT_START - 2 * PAGE, "Application overlaps FDS")
    require(bootloader and min(bootloader) == BOOT_START and max(bootloader) < MBR_PARAMS, "Unexpected Bootloader region")
    require(settings and min(settings) == MBR_PARAMS and max(settings) < FLASH, "Settings outside their two pages")
    require(all(sd.get(address, 0xFF) == 0xFF for address in range(0xFF8, 0x1000)), "MBR pointers already set")

    flash = bytearray(b"\xFF" * FLASH)
    flash[APP_START:APP_START + len(application)] = application
    for component in (sd, bootloader, settings):
        for address, byte in component.items():
            flash[address] = byte
    # Nordic MBR gives these Flash words priority over the optional UICR pointers.
    struct.pack_into("<II", flash, 0xFF8, BOOT_START, MBR_PARAMS)
    validate_vectors(flash[BOOT_START:], BOOT_START, MBR_PARAMS, BOOT_RAM_START)
    return bytes(flash)


def settings_page(blob, sd, application, key):
    # Nordic pc-nrfutil 6.1.7 and nRF5 SDK 17.1 fields for settings version 2.
    crc, schema, app, boot, layout, bank, size, img_crc, code = struct.unpack_from("<9I", blob)
    require((schema, app, boot, layout, bank, size, code) ==
            (2, FACTORY_VERSION, BOOT_VERSION, 0, 0, len(application), 1), "Unexpected initial settings or bank 0")
    require(img_crc == binascii.crc32(application) and crc == binascii.crc32(blob[4:0x5C]),
            "Application or settings CRC mismatch")
    require(struct.unpack_from("<I", blob, 0x25C)[0] == binascii.crc32(blob[0x260:0x323]),
            "Boot validation CRC mismatch")
    require(struct.unpack_from("<I", blob, 0x34)[0] == len(sd) and blob[0x260] == blob[0x2A1] == 3,
            "Expected signed S112 and application boot validation")
    check_signature(key, sd, blob[0x261:0x2A1])
    check_signature(key, application, blob[0x2A2:0x2E2])


def verify_components(files, key, version):
    app = files[APP_BIN]
    app_hex = hex_records(files[APP_HEX])
    require(sha(files[SD_HEX]) == S112_SHA256, "S112 HEX differs from the pinned reference")
    sd = hex_records(files[SD_HEX])
    bootloader = hex_records(files[BOOT_HEX])
    settings = hex_records(files[SETTINGS_HEX])
    require(8 <= len(app) <= APP_LIMIT - APP_START, "Unexpected application size")
    check_records(app_hex, APP_START, APP_START + len(app))
    require(bytes(app_hex[address] for address in range(APP_START, APP_START + len(app))) == app,
            "Application HEX and BIN differ")
    validate_vectors(app, APP_START, APP_START + len(app), 0x200022D8)

    flash = pack_flash(sd, app, bootloader, settings)
    require(flash.count(key_bytes(key), BOOT_START, MBR_PARAMS) == 1, "Bootloader has a different signing key")
    require(flash[MBR_PARAMS:SETTINGS_START] == flash[SETTINGS_START:FLASH], "Settings backup differs")
    settings_page(flash[SETTINGS_START:], flash[0x1000:max(sd) + 1], app, key)

    check_records(hex_map := hex_records(files[FACTORY_HEX]), 0, FLASH)
    require(bytes(hex_map[x] for x in range(FLASH)) == files[FACTORY_BIN] == flash,
            "Factory HEX, BIN and independently merged components differ")
    return {"bytes": len(flash), "appBytes": len(app), "bootloaderBytes": max(bootloader) + 1 - BOOT_START,
            "bootloaderStart": BOOT_START, "appStart": APP_START, "appLimit": APP_LIMIT,
            "fdsStart": BOOT_START - 2 * PAGE, "fdsPages": 2, "mbrParams": MBR_PARAMS, "settings": SETTINGS_START,
            "sha256": sha(flash), "signerSha256": key_fingerprint(key), "dfuNextVersion": version}


def check_ota(path, key, app, version):
    candidate = load_package(path)
    require(candidate.hardware_version == HW_VERSION and candidate.sd_req == (FWID,) and
            candidate.firmware_version == version and FACTORY_VERSION < version and
            not candidate.debug and candidate.boot_validation == 3, "Unexpected owner OTA metadata")
    require(candidate.image == app, "OTA BIN differs from the application image")
    verify(candidate, key)
    return package_details(candidate, key)


def nordic_tool(path):
    path = path.resolve()
    require(sha(read_bounded(path, 30 * 1024 * 1024)) == NRFUTIL_SHA256 and b"6.1.7" in command(path, "version"),
            "Use the checksum-pinned Linux Nordic pc-nrfutil 6.1.7")
    return path


def package_update(tool, app_hex, destination, private, key, image, version):
    require(uint(version) and version > FACTORY_VERSION, "Use a strictly newer DFU application version")
    command(tool, "pkg", "generate", "--application", app_hex, "--key-file", private, "--hw-version", str(HW_VERSION),
            "--sd-req", hex(FWID), "--application-version", str(version), "--app-boot-validation",
            "VALIDATE_ECDSA_P256_SHA256", destination)
    return check_ota(destination, key, image, version)


def compiler_version():
    compiler = command("arm-none-eabi-gcc", "--version").decode().splitlines()[0]
    require(re.search(r"\b12\.2\.1\b", compiler), "Use the pinned GNU Arm GCC 12.2.1")
    return compiler


def compile_app(repo, source):
    pinned_upstream(repo)
    stage_source(git(repo, "archive", REVISION, *APP_INPUTS), source, lite=True)
    config = (source / SDK / "sdk_config.h").read_text()
    for name, value in {"NRF_SDH_CLOCK_LF_SRC": 0, "NRF_SDH_CLOCK_LF_RC_CTIV": 16, "NRF_SDH_CLOCK_LF_RC_TEMP_CTIV": 2,
                        "NRF_SDH_CLOCK_LF_ACCURACY": 1, "FDS_VIRTUAL_PAGES": 2, "FDS_VIRTUAL_PAGE_SIZE": 1024,
                        "FDS_VIRTUAL_PAGES_RESERVED": 0}.items():
        require(re.search(rf"(?m)^#define {name} {value}\b", config), f"Owner app configuration mismatch: {name}")
    return compile_application(source, lite=True, hardware_startup=True)


def factory_build(args):
    private, key = owner_key(args.signing_key)
    require(not private.is_relative_to(args.output.resolve()), "Keep the signing key outside the output")
    tool = nordic_tool(args.nrfutil)
    compiler = compiler_version()
    with tempfile.TemporaryDirectory(prefix="afe-owner-") as temporary:
        root = Path(temporary)
        sdk = stage_sdk(args.sdk_zip, root)
        ecc = sdk / "external/micro-ecc/micro-ecc"
        stage_ecc(args.micro_ecc, ecc)
        boot = compile_bootloader(sdk, key)
        elf = compile_app(args.upstream, root / "app")
        application = app_image(elf)
        objcopy(elf, root / APP_HEX, "-O", "ihex")
        objcopy(elf, root / APP_BIN, "-O", "binary", "--gap-fill=0xff")
        require((root / APP_BIN).read_bytes() == application, "objcopy BIN differs from ARM ELF")
        objcopy(boot, root / BOOT_HEX, "-O", "ihex", "-R", ".uicr_bootloader_start_address",
                "-R", ".uicr_mbr_params_page")
        softdevice = (root / "app" / SD_PATH).read_bytes()
        require(sha(softdevice) == S112_SHA256, "Unexpected S112 7.3.0 image")
        (root / SD_HEX).write_bytes(softdevice)
        command(tool, "settings", "generate", "--family", "NRF52810", "--start-address", str(SETTINGS_START),
                "--application", root / APP_HEX, "--softdevice", root / SD_HEX,
                "--application-version", str(FACTORY_VERSION), "--bootloader-version", str(BOOT_VERSION),
                "--bl-settings-version", "2", "--app-boot-validation", "VALIDATE_ECDSA_P256_SHA256",
                "--sd-boot-validation", "VALIDATE_ECDSA_P256_SHA256", "--key-file", private, root / SETTINGS_HEX)
        dfu = package_update(tool, root / APP_HEX, root / OTA_ZIP, private, key, application, args.dfu_version)
        flash = pack_flash(hex_records(softdevice), application,
                           hex_records((root / BOOT_HEX).read_bytes()), hex_records((root / SETTINGS_HEX).read_bytes()))
        (root / FACTORY_BIN).write_bytes(flash)
        objcopy(root / FACTORY_BIN, root / FACTORY_HEX, "-I", "binary", "-O", "ihex")
        (root / PUBKEY).write_bytes(key.public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
        files = {name: (root / name).read_bytes() for name in PROGRAM_FILES}
        layout = verify_components(files, key, args.dfu_version)
        manifest = {
            "schema": 1, "mode": "owner-swd", "hardwareTested": False, "profile": PROFILE["id"],
            "expectedConfiguration": PROFILE["fullConfiguration"], "compiler": compiler,
            "upstreamRevision": REVISION, "sdkSha256": SDK_SHA256, "microEccRevision": ECC_REVISION,
            "factoryDfuVersion": FACTORY_VERSION, "factoryBootloaderVersion": BOOT_VERSION,
            "settingsVersion": 2, "dfu": dfu, "layout": layout, "appMemory": memory_report(elf, application, lite=True),
            "bootloaderMemory": boot_memory(boot),
        }
        files.update({
            "manifest.json": encoded_json(manifest),
            "SWD_GUIDE.md": (FIRMWARE / "docs/OWNER_SWD_DFU.md").read_bytes(),
            "LICENSE-NORDIC.txt": (sdk / "license.txt").read_bytes(),
            "LICENSE-micro-ecc.txt": (ecc / "LICENSE.txt").read_bytes(),
            "UPSTREAM_COPYING.txt": (FIRMWARE / "LICENSE.upstream").read_bytes(),
            "FONT_LICENSE.txt": (FIRMWARE / "docs/FONT_LICENSE").read_bytes(),
        })
        write_bundle(args.output, files)
    return manifest


def verify_bundle(folder, expected=None):
    checksums = read_bounded(folder / "SHA256SUMS", 8192).decode().splitlines()
    require(len(checksums) == len(BUNDLE_FILES), "Unexpected bundle file count")
    files = {}
    for entry in checksums:
        value, name = entry.split("  ", 1)
        require(digest(value) and name in BUNDLE_FILES and name not in files, "Invalid checksum manifest entry")
        files[name] = read_bounded(folder / name, 1024 * 1024)
        require(sha(files[name]) == value, f"SHA-256 mismatch: {name}")
    key = load_public_key(files[PUBKEY])
    require(expected is None or expected.lower() == key_fingerprint(key), "Unexpected owner signing fingerprint")
    manifest = json.loads(files["manifest.json"])
    require(manifest["mode"] == "owner-swd" and manifest["profile"] == PROFILE["id"], "Unexpected bundle profile")
    version = manifest["dfu"]["dfu_application_version"]
    require(verify_components(files, key, version) == manifest["layout"], "Memory map differs from manifest")
    require(check_ota(folder / OTA_ZIP, key, files[APP_BIN], version) == manifest["dfu"], "OTA manifest differs from ZIP")
    return manifest


def newer_update(args):
    private, key = owner_key(args.signing_key)
    tool = nordic_tool(args.nrfutil)
    manifest = verify_bundle(args.factory, key_fingerprint(key))
    require(uint(args.installed_version) and manifest["factoryDfuVersion"] <= args.installed_version < args.dfu_version,
            "Update must advance the installed DFU application version")
    compiler_version()
    with tempfile.TemporaryDirectory(prefix="afe-owner-ota-") as temporary:
        root = Path(temporary)
        elf = compile_app(args.upstream, root / "app")
        objcopy(elf, root / APP_HEX, "-O", "ihex")
        report = package_update(tool, root / APP_HEX, root / OTA_ZIP, private, key, app_image(elf), args.dfu_version)
        write_bundle(args.output, {OTA_ZIP: (root / OTA_ZIP).read_bytes(), "manifest.json": encoded_json({
            "schema": 1, "mode": "owner-ota-only", "hardwareTested": False, "signerSha256": key_fingerprint(key), "dfu": report,
        })})
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    keygen = actions.add_parser("generate-key")
    keygen.add_argument("path", type=Path)
    factory = actions.add_parser("build")
    factory.add_argument("--sdk-zip", type=Path, required=True)
    factory.add_argument("--micro-ecc", type=Path, default=FIRMWARE / "build/vendor/micro-ecc-v2")
    update = actions.add_parser("ota")
    update.add_argument("--factory", type=Path, required=True)
    update.add_argument("--installed-version", type=int, required=True)
    update.add_argument("--dfu-version", type=int, required=True)
    factory.add_argument("--dfu-version", type=int, default=FACTORY_VERSION + 1)
    for action in (factory, update):
        action.add_argument("--signing-key", type=Path, required=True)
        action.add_argument("--upstream", type=Path, default=FIRMWARE / "build/upstream-v19")
        action.add_argument("--nrfutil", type=Path, required=True)
        action.add_argument("--output", type=Path, required=True)
    check = actions.add_parser("verify")
    check.add_argument("folder", type=Path)
    check.add_argument("--expected-key-sha256")
    args = parser.parse_args()
    try:
        if args.action == "generate-key":
            report = generate_key(args.path)
        elif args.action == "build":
            report = factory_build(args)
        elif args.action == "ota":
            report = newer_update(args)
        else:
            report = verify_bundle(args.folder, args.expected_key_sha256)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"AFE owner build: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
