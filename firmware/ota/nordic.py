"""Read-only inspection of application ZIPs for Nordic nRF5 SDK Secure DFU.

The relevant wire schema is Nordic's dfu-cc.proto in SDK 17.1.0. Signature
input and byte order are shared with Nordic pc-nrfutil 6.1.7.
"""

import hashlib
import io
import json
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

MAX_APPLICATION = 192 * 1024
MAX_ARCHIVE = 1024 * 1024


class DfuError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise DfuError(message)


def read_bounded(path, limit):
    with Path(path).open("rb") as handle:
        data = handle.read(limit + 1)
    require(0 < len(data) <= limit, f"File exceeds bounds or is empty: {Path(path).name}")
    return data


def unique_json(pairs):
    values = dict(pairs)
    require(len(values) == len(pairs), "Duplicate JSON property")
    return values


def varint(data, offset):
    value = 0
    for shift in range(0, 35, 7):
        require(offset < len(data), "Truncated DFU varint")
        byte = data[offset]
        offset += 1
        value |= (byte & 0x7F) << shift
        if byte < 128:
            require(value <= 0xFFFFFFFF, "DFU integer is outside uint32")
            return value, offset
    raise DfuError("Oversized DFU varint")


def fields(data, schema, repeated=()):
    """Decode the bounded DFU messages and reject ambiguous duplicate fields."""
    result = {field: [] for field in repeated}
    offset = 0
    while offset < len(data):
        tag, offset = varint(data, offset)
        field, wire = divmod(tag, 8)
        require(wire in schema.get(field, ()), "Unexpected DFU protobuf field or wire type")
        if wire == 0:
            value, offset = varint(data, offset)
        else:
            size, offset = varint(data, offset)
            require(size <= len(data) - offset, "Truncated DFU protobuf data")
            value = data[offset:offset + size]
            offset += size
        if field in repeated:
            result[field].append(value)
        else:
            require(field not in result, "Duplicate DFU protobuf field")
            result[field] = value
    return result


def softdevices(items):
    ids = []
    for item in items:
        if isinstance(item, int):
            ids.append(item)
            continue
        offset = 0
        while offset < len(item):
            value, offset = varint(item, offset)
            ids.append(value)
    require(0 < len(ids) <= 16 and len(ids) == len(set(ids)), "Invalid SoftDevice requirements")
    return tuple(ids)


@dataclass(frozen=True)
class ApplicationPackage:
    archive: bytes
    image: bytes
    init: bytes
    signature: bytes | None
    hardware_version: int
    firmware_version: int
    sd_req: tuple[int, ...]
    debug: bool
    boot_validation: int
    boot_signature: bytes

    def report(self, public_key=None):
        return {
            "type": "nrf5-secure-dfu-application",
            "archive_bytes": len(self.archive),
            "archive_sha256": hashlib.sha256(self.archive).hexdigest(),
            "application_bytes": len(self.image),
            "application_sha256": hashlib.sha256(self.image).hexdigest(),
            "hardware_version": self.hardware_version,
            "dfu_application_version": self.firmware_version,
            "sd_req": list(self.sd_req),
            "debug": self.debug,
            "boot_validation": self.boot_validation,
            "signature": (
                "verified-against-supplied-public-key" if public_key is not None and verify(self, public_key)
                else "present-unverified" if self.signature is not None
                else "absent"
            ),
        }


def load_package(path):
    archive = read_bounded(path, MAX_ARCHIVE)
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as package:
            entries = {entry.filename: entry for entry in package.infolist()}
            require(len(entries) == len(package.infolist()) == 3 and "manifest.json" in entries,
                    "Expected one application, one init packet and one manifest")
            require(all(entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) and
                        not entry.flag_bits & 1 for entry in entries.values()),
                    "Unsupported ZIP compression or encryption")
            require(entries["manifest.json"].file_size <= 8192, "Oversized DFU manifest")
            manifest = json.loads(package.read("manifest.json"), object_pairs_hook=unique_json)
            require(isinstance(manifest, dict) and set(manifest) == {"manifest"}, "Invalid DFU manifest")
            manifest = manifest["manifest"]
            require(isinstance(manifest, dict) and set(manifest) == {"application"},
                    "Only application-only Nordic ZIPs are supported")
            application = manifest["application"]
            require(isinstance(application, dict) and set(application) == {"bin_file", "dat_file"},
                    "Invalid application manifest")
            image_name, init_name = application["bin_file"], application["dat_file"]
            require(isinstance(image_name, str) and re.fullmatch(r"[\w.-]+\.bin", image_name, re.ASCII) and
                    isinstance(init_name, str) and re.fullmatch(r"[\w.-]+\.dat", init_name, re.ASCII) and
                    set(entries) == {"manifest.json", image_name, init_name},
                    "Unexpected ZIP member name or layout")
            require(8 <= entries[image_name].file_size <= MAX_APPLICATION and
                    0 < entries[init_name].file_size <= 4096, "DFU image or init packet exceeds bounds")
            image, dat = package.read(image_name), package.read(init_name)
    except (zipfile.BadZipFile, RuntimeError, UnicodeError, json.JSONDecodeError) as error:
        raise DfuError("Invalid Nordic DFU ZIP: " + str(error)) from error

    packet = fields(dat, {1: (2,), 2: (2,)})
    require(len(packet) == 1, "Expected one Nordic DFU command")
    signature = None
    if 2 in packet:
        signed = fields(packet[2], {1: (2,), 2: (0,), 3: (2,)})
        require(set(signed) == {1, 2, 3} and signed[2] == 0 and len(signed[3]) == 64,
                "Expected a Nordic P-256/SHA-256 init signature")
        command, signature = signed[1], signed[3]
    else:
        command = packet[1]
    command = fields(command, {1: (0,), 2: (2,)})
    require(command.get(1) == 1 and 2 in command, "Expected a Nordic init command")
    init = command[2]
    raw = fields(init, {1: (0,), 2: (0,), 3: (0, 2), 4: (0,), 5: (0,), 6: (0,), 7: (0,),
                        8: (2,), 9: (0,), 10: (2,)}, repeated=(3, 10))
    require({1, 2, 4, 7, 8} <= raw.keys() and raw[4] == 0 and raw.get(5, 0) == raw.get(6, 0) == 0,
            "Package is not a plain internal application image")
    require(raw[7] == len(image), "Application size does not match init packet")
    digest = fields(raw[8], {1: (0,), 2: (2,)})
    require(digest.get(1) == 3 and digest.get(2) == hashlib.sha256(image).digest()[::-1],
            "Application SHA-256 does not match Nordic init packet")
    require(raw.get(9, 0) in (0, 1), "Invalid Nordic debug flag")
    require(len(raw[10]) <= 1, "Expected at most one application boot validation record")
    boot = fields(raw[10][0], {1: (0,), 2: (2,)}) if raw[10] else {1: 1, 2: b""}
    require(set(boot) == {1, 2} and boot[1] in (0, 1, 2, 3) and
            len(boot[2]) == (64 if boot[1] == 3 else 0), "Invalid application boot validation")
    return ApplicationPackage(archive, image, init, signature, raw[2], raw[1],
                              softdevices(raw[3]), bool(raw.get(9, 0)), boot[1], boot[2])


def load_public_key(data):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    try:
        key = serialization.load_pem_public_key(data)
    except ValueError as error:
        raise DfuError("Expected a PEM public key (SPKI)") from error
    require(isinstance(key, ec.EllipticCurvePublicKey) and isinstance(key.curve, ec.SECP256R1),
            "Expected a P-256 public key")
    return key


def key_fingerprint(key):
    from cryptography.hazmat.primitives import serialization

    return hashlib.sha256(key.public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo,
    )).hexdigest()


def check_signature(key, payload, signature):
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec, utils

    der = utils.encode_dss_signature(int.from_bytes(signature[:32], "little"),
                                    int.from_bytes(signature[32:], "little"))
    try:
        key.verify(der, payload, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature as error:
        raise DfuError("DFU signature does not match the supplied public key") from error


def verify(package, public_key):
    require(package.signature is not None, "DFU init packet is unsigned")
    check_signature(public_key, package.init, package.signature)
    if package.boot_validation == 3:
        check_signature(public_key, package.image, package.boot_signature)
    return True
