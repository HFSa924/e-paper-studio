"""Check the actual owner SWD outputs and Nordic/micro-ecc signature byte order."""

import argparse
import ctypes
import hashlib
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import ec

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ota"))
from nordic import DfuError, load_package, load_public_key
from owner_bootloader import key_bytes, stage_ecc
from owner_swd import (
    APP_BIN, BOOT_HEX, FACTORY_BIN, FACTORY_HEX, OTA_ZIP, PROGRAM_FILES, PUBKEY, SD_HEX, SETTINGS_HEX,
    check_ota, verify_bundle, verify_components,
)


def rejects(call):
    try:
        call()
    except DfuError:
        return
    raise AssertionError("Unexpectedly accepted a modified or foreign artifact")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--micro-ecc", type=Path, required=True)
    args = parser.parse_args()
    manifest = verify_bundle(args.bundle)
    key = load_public_key((args.bundle / PUBKEY).read_bytes())
    foreign = ec.generate_private_key(ec.SECP256R1()).public_key()
    package_path = args.bundle / OTA_ZIP
    package = load_package(package_path)
    files = {name: (args.bundle / name).read_bytes() for name in PROGRAM_FILES}

    rejects(lambda: check_ota(package_path, foreign, files[APP_BIN], package.firmware_version))
    rejects(lambda: check_ota(package_path, key, files[APP_BIN], manifest["factoryDfuVersion"]))
    assert manifest["hardwareTested"] is False
    for name, corrupt in (
        (APP_BIN, bytes([files[APP_BIN][0] ^ 1]) + files[APP_BIN][1:]),
        (BOOT_HEX, files[BOOT_HEX] + b":00000001FF\n"),
        (SD_HEX, files[SD_HEX].replace(b"\n", b"\n\n", 1)),
        (SETTINGS_HEX, files[SETTINGS_HEX][files[SETTINGS_HEX].index(b"\n")+1:]),
        (FACTORY_BIN, files[FACTORY_BIN][:-1] + b"\x00"),
        (FACTORY_HEX, files[FACTORY_HEX] + b":00000001FF\n"),
    ):
        rejects(lambda: verify_components({**files, name: corrupt}, key, package.firmware_version))

    # Nordic converts SHA-256 to native little-endian for this backend. DAT
    # signatures and the bootloader's embedded public coordinates are already LE.
    with tempfile.TemporaryDirectory(prefix="afe-micro-ecc-test-") as tmp:
        root = Path(tmp)
        stage_ecc(args.micro_ecc, root)
        library = root / "libafe_verify.so"
        subprocess.run([
            "cc", "-shared", "-fPIC", "-O2", "-DuECC_WORD_SIZE=4", "-DuECC_VLI_NATIVE_LITTLE_ENDIAN=1",
            "-DuECC_OPTIMIZATION_LEVEL=1", "-DuECC_SUPPORTS_secp160r1=0", "-DuECC_SUPPORTS_secp192r1=0",
            "-DuECC_SUPPORTS_secp224r1=0", "-DuECC_SUPPORTS_secp256k1=0", "-DuECC_SUPPORT_COMPRESSED_POINT=0",
            root / "uECC.c", "-o", library,
        ], check=True, timeout=30)
        uecc = ctypes.CDLL(str(library))
        uecc.uECC_secp256r1.restype = ctypes.c_void_p
        uecc.uECC_verify.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint, ctypes.c_char_p, ctypes.c_void_p]
        uecc.uECC_verify.restype = ctypes.c_int
        curve = uecc.uECC_secp256r1()
        for payload, signature in ((package.init, package.signature), (package.image, package.boot_signature)):
            digest = hashlib.sha256(payload).digest()[::-1]
            assert uecc.uECC_verify(key_bytes(key), digest, 32, signature, curve) == 1
            assert uecc.uECC_verify(key_bytes(foreign), digest, 32, signature, curve) == 0
            damaged = bytes([digest[0] ^ 1]) + digest[1:]
            assert uecc.uECC_verify(key_bytes(key), damaged, 32, signature, curve) == 0
    print("Owner SWD layout, mirrored settings, HEX/BIN, OTA authenticity and P-256 byte order passed")
    print("Foreign key, downgraded version and modified artifacts rejected")


if __name__ == "__main__":
    main()
