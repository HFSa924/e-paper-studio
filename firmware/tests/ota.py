"""Host tests using ephemeral signatures and inert bytes. No device or vendor key."""

import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ota"))
from nordic import DfuError, key_fingerprint, load_package, verify
import direct_ota
import release


def uint(value):
    result = bytearray()
    while value > 127:
        result.append((value & 127) | 128)
        value >>= 7
    return bytes(result + bytes([value]))


def scalar(field, value):
    return uint(field << 3) + uint(value)


def blob(field, value):
    return uint((field << 3) | 2) + uint(len(value)) + value


def signed_bytes(key, data):
    r, s = utils.decode_dss_signature(key.sign(data, ec.ECDSA(hashes.SHA256())))
    return r.to_bytes(32, "little") + s.to_bytes(32, "little")


def package(path, image, key, *, version=27, debug=False, wrong_hash=False, extra=None):
    digest = hashlib.sha256(image).digest()[::-1] if not wrong_hash else b"\xff" * 32
    init = (scalar(1, version) + scalar(2, 52) + blob(3, uint(release.FWID)) + scalar(4, 0) +
            scalar(7, len(image)) + blob(8, scalar(1, 3) + blob(2, digest)) + scalar(9, debug) +
            blob(10, scalar(1, 1) + blob(2, b"")))
    command = scalar(1, 1) + blob(2, init)
    packet = blob(2, blob(1, command) + scalar(2, 0) + blob(3, signed_bytes(key, init))) if key else blob(1, command)
    manifest = {"manifest": {"application": {"bin_file": "mock.bin", "dat_file": "mock.dat"}}}
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("mock.bin", image)
        archive.writestr("mock.dat", packet)
        if extra:
            archive.writestr(extra, b"test")


def elf_bytes(image, *, address=release.APP_START):
    ident = b"\x7fELF\x01\x01\x01" + bytes(9)
    entry = release.APP_START + 9
    header = struct.pack("<HHIIIIIHHHHHH", 2, 40, 1, entry, 52, 0, 0, 52, 32, 1, 0, 0, 0)
    load = struct.pack("<8I", 1, 84, address, address, len(image), len(image), 5, 4)
    return ident + header + load + image


class OtaTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.private = ec.generate_private_key(ec.SECP256R1())
        self.public = self.private.public_key()
        self.public_path = self.root / "public.pem"
        self.public_path.write_bytes(self.public.public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo,
        ))
        self.image = struct.pack("<II", 0x20006000, release.APP_START + 9) + bytes(32)
        self.archive = self.root / "candidate-test.zip"
        package(self.archive, self.image, self.private)

    def test_nordic_signed_init_and_key_fingerprint(self):
        item = load_package(self.archive)
        self.assertEqual(item.sd_req, (0x126,))
        self.assertEqual(item.firmware_version, 27)
        self.assertEqual(item.report()["signature"], "present-unverified")
        self.assertTrue(verify(item, self.public))
        self.assertEqual(item.report(self.public)["signature"], "verified-against-supplied-public-key")
        with self.assertRaisesRegex(DfuError, "signature"):
            verify(item, ec.generate_private_key(ec.SECP256R1()).public_key())

    @unittest.skipUnless(os.environ.get("AFE_TEST_NRFUTIL"), "Set AFE_TEST_NRFUTIL to test with Nordic pc-nrfutil")
    def test_interoperability_with_nordic_signer(self):
        raw = bytes(range(48))  # Deliberately no valid application vectors or code.
        ihex = self.root / "fixture.hex"
        private = self.root / "ephemeral.pem"
        private.write_bytes(self.private.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption(),
        ))

        def record(address, kind, payload):
            data = bytes([len(payload), address >> 8, address & 255, kind]) + payload
            return ":" + (data + bytes([-sum(data) & 255])).hex().upper()

        ihex.write_text("\n".join([
            record(0, 4, b"\x00\x01"), record(0x9000, 0, raw), record(0, 1, b""),
        ]) + "\n")
        output = self.root / "tool-fixture.zip"
        subprocess.run([
            os.environ["AFE_TEST_NRFUTIL"], "pkg", "generate",
            "--application", str(ihex), "--key-file", str(private), "--hw-version", "52", "--sd-req", "0x126",
            "--application-version", "27", "--app-boot-validation", "VALIDATE_ECDSA_P256_SHA256", str(output),
        ], check=True, timeout=30, capture_output=True)
        item = load_package(output)
        self.assertEqual(item.image, raw)
        self.assertEqual(item.boot_validation, 3)
        self.assertTrue(verify(item, self.public))
        with self.assertRaisesRegex(DfuError, "vectors"):
            release.validate_vectors(item.image)

    def test_unsigned_corrupted_and_extra_payload(self):
        package(self.archive, self.image, None)
        with self.assertRaisesRegex(DfuError, "unsigned"):
            verify(load_package(self.archive), self.public)
        package(self.archive, self.image, self.private, wrong_hash=True)
        with self.assertRaisesRegex(DfuError, "SHA-256"):
            load_package(self.archive)
        package(self.archive, self.image, self.private, extra="bootloader.bin")
        with self.assertRaisesRegex(DfuError, "Expected one application"):
            load_package(self.archive)

    def test_arm_layout_rejects_non_application_load(self):
        elf = self.root / "mock.elf"
        elf.write_bytes(elf_bytes(self.image))
        self.assertEqual(release.app_image(elf), self.image)
        elf.write_bytes(elf_bytes(self.image, address=0x29000))
        with self.assertRaisesRegex(DfuError, "outside"):
            release.app_image(elf)

    def fixture(self, recovery_version=28):
        stock = self.root / "stock-test.zip"
        package(stock, self.image, self.private, version=recovery_version)
        boot = {
            "reference": "synthetic", "sha256": "a" * 64, "softdevice": "S112 7.3.0", "sd_fwid": 0x126,
            "app_start": 0x19000, "ram_start": 0x200022D8, "address": 0x29000, "fds_start": 0x27000,
            "preserved_bytes": 8192, "mbr_params": 0x2E000, "settings_version": 2, "settings_address": 0x2F000,
            "signed_updates": True, "signed_boot": False, "public_key_sha256": key_fingerprint(self.public),
            "prevent_downgrade": True, "accept_same_version": True, "hardware_version": 52,
            "installed_dfu_version": 25, "installed_app_bytes": 48000, "bank_policy": "single-fallback",
        }
        board = {
            "reference": "synthetic", "profile": release.PROFILE["id"], "revision": "Mock",
            "part": "52811", "flash_bytes": release.FLASH, "ram_bytes": release.RAM,
            "panel": "SSD1619_420_BWR", "configuration": release.PROFILE["fullConfiguration"],
        }
        recovery = {
            "reference": "synthetic", "archive_sha256": release.sha(stock.read_bytes()),
            "gatt_version": 25, "bootloader_sha256": boot["sha256"], "preserved_fds_verified": True,
            "interrupted_single_bank_verified": True,
        }
        return {"schema": 1, "board": board, "bootloader": boot, "recovery": recovery}, stock

    def test_rollback_version_and_bank_authorization(self):
        record, stock = self.fixture(recovery_version=25)
        with self.assertRaisesRegex(DfuError, "恢復 ZIP 的 DFU 版本"):
            release.check_evidence(record, stock, self.public_path, self.image, 27)
        record, stock = self.fixture()
        image = self.image.ljust(57212, b"\xff")
        record["bootloader"]["bank_policy"] = "dual-only"
        with self.assertRaisesRegex(DfuError, "dual bank"):
            release.check_evidence(record, stock, self.public_path, image, 27)
        record["bootloader"]["bank_policy"] = "single-fallback"
        record["recovery"]["interrupted_single_bank_verified"] = False
        with self.assertRaisesRegex(DfuError, "中斷恢復"):
            release.check_evidence(record, stock, self.public_path, image, 27)
        record["recovery"]["interrupted_single_bank_verified"] = True
        self.assertEqual(release.check_evidence(record, stock, self.public_path, image, 27)[-2:], ("single", "single"))

    def test_promotion_requires_exact_tested_package_and_preserves_bytes(self):
        record, stock = self.fixture()
        evidence = release.check_evidence(record, stock, self.public_path, self.image, 27)
        out = self.root / "promotion"
        args = SimpleNamespace(candidate=self.archive, app_version=27, output=out)
        with self.assertRaisesRegex(DfuError, "候選 ZIP"):
            release.promote(args, record, self.image, *evidence)
        self.assertFalse(out.exists())
        record["qualification"] = {
            "reference": "synthetic", "bootloader_sha256": record["bootloader"]["sha256"],
            "candidate_archive_sha256": release.sha(self.archive.read_bytes()),
            "recovery_archive_sha256": release.sha(stock.read_bytes()),
            "upgrade_recovery_and_afe_regression_passed": True,
        }
        manifest = release.promote(args, record, self.image, *evidence)
        self.assertEqual(manifest["status"], "Deployment-ready")
        self.assertEqual((out / release.UPDATE_NAME).read_bytes(), self.archive.read_bytes())
        self.assertEqual((out / release.RECOVERY_NAME).read_bytes(), stock.read_bytes())
        self.assertIn(release.sha(stock.read_bytes()), (out / "SHA256SUMS").read_text())

    def test_checked_in_evidence_cannot_create_a_candidate(self):
        elf, out = self.root / "mock.elf", self.root / "blocked"
        elf.write_bytes(elf_bytes(self.image))
        result = subprocess.run(
            [sys.executable, release.__file__, "stage", "--elf", str(elf), "--output", str(out)],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 2)
        self.assertEqual(json.loads(result.stderr)["status"], "Blocked")
        self.assertFalse(out.exists())

    def direct_fixture(self, *, size=53464):
        record, _ = self.fixture()
        record.pop("recovery")
        boot = record["bootloader"]
        boot["signature_verification"] = {
            "reference": "Host fixture only", "bootloader_sha256": boot["sha256"], "enforced": True,
        }
        image = self.image.ljust(size, b"\xff")
        elf = elf_bytes(image)
        build = self.root / "build"
        build.mkdir()
        (build / direct_ota.IMAGE).write_bytes(elf)
        (build / "manifest.json").write_text(json.dumps({
            "mode": "experimental-direct-ota", "profileId": release.PROFILE["id"],
            "expectedDfu": direct_ota.EXPECTED_DFU, "elfSha256": release.sha(elf),
            "applicationSha256": release.sha(image),
        }))
        package(self.archive, image, self.private)
        return record, SimpleNamespace(
            build=build, candidate=self.archive, candidate_sha256=release.sha(self.archive.read_bytes()),
            public_key=self.public_path, accept_permanent_loss=True, output=self.root / "direct",
        )

    def test_direct_single_bank_preserves_authorized_zip_without_recovery(self):
        record, args = self.direct_fixture()
        manifest = direct_ota.prepare(args, record)
        self.assertEqual(manifest["status"], "Experimental")
        self.assertFalse(manifest["hardwareTested"])
        self.assertEqual(manifest["dfuBank"], "single")
        self.assertTrue(manifest["permanentLossAccepted"])
        self.assertEqual(manifest["dfu"]["application_bytes"], 53464)
        output = args.output / direct_ota.DIRECT_NAME
        self.assertEqual(output.read_bytes(), self.archive.read_bytes())
        self.assertIn(release.sha(output.read_bytes()), (args.output / "SHA256SUMS").read_text())

    def test_direct_risk_acceptance_requires_trust_for_exact_bootloader(self):
        record, args = self.direct_fixture()
        args.accept_permanent_loss = False
        with self.assertRaisesRegex(DfuError, "永久損壞"):
            direct_ota.prepare(args, record)
        args.accept_permanent_loss = True
        boot = record["bootloader"]
        boot["signature_verification"]["bootloader_sha256"] = "b" * 64
        with self.assertRaisesRegex(DfuError, "簽章執行證據"):
            direct_ota.prepare(args, record)
        boot["signature_verification"]["bootloader_sha256"] = boot["sha256"]
        boot["signed_updates"] = False
        with self.assertRaisesRegex(DfuError, "未證實.*強制驗證"):
            direct_ota.prepare(args, record)
        boot["signed_updates"] = True
        boot["public_key_sha256"] = release.PUBLIC_REFERENCE_KEY
        with self.assertRaisesRegex(DfuError, "私鑰已公開"):
            direct_ota.prepare(args, record)
        self.assertFalse(args.output.exists())

    def test_direct_rejects_incompatible_version_bank_and_bytes(self):
        record, args = self.direct_fixture()
        boot = record["bootloader"]
        boot["installed_dfu_version"] = 28
        with self.assertRaisesRegex(DfuError, "實機版本規則"):
            direct_ota.prepare(args, record)
        boot["installed_dfu_version"] = 25
        boot["bank_policy"] = "dual-only"
        with self.assertRaisesRegex(DfuError, "dual bank"):
            direct_ota.prepare(args, record)
        boot["bank_policy"] = "single-fallback"
        args.candidate_sha256 = "0" * 64
        with self.assertRaisesRegex(DfuError, "候選 ZIP 的 SHA-256"):
            direct_ota.prepare(args, record)
        candidate = load_package(self.archive)
        package(self.archive, candidate.image[:-1] + b"\x00", self.private)
        args.candidate_sha256 = release.sha(self.archive.read_bytes())
        with self.assertRaisesRegex(DfuError, "BIN 與構建的 ARM 映像不同"):
            direct_ota.prepare(args, record)
        self.assertFalse(args.output.exists())


if __name__ == "__main__":
    unittest.main()
