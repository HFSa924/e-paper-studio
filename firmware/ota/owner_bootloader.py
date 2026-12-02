"""Compile the board-specific owner bootloader from pristine Nordic SDK sources."""

import hashlib
import io
import re
import shutil
import subprocess
import tarfile
import zipfile
from pathlib import Path

from nordic import require
from upstream_candidates import command, git
from compile_arm import arm_environment

SDK_URL = "https://developer.nordicsemi.com/nRF5_SDK/nRF5_SDK_v17.x.x/nRF5_SDK_17.1.0_ddde560.zip"
SDK_SHA256 = "5bfe38e744c39fd7f30e10077ba12df306ef91f368894795d6a3e7a62dc68061"
SDK_DIRECTORY = "nRF5_SDK_17.1.0_ddde560"
ECC_URL = "https://github.com/kmackay/micro-ecc.git"
ECC_REVISION = "08896c7872c861617a1800de314efe29b7a6961b"
BOOT_START = 0x29000
MBR_PARAMS = 0x2E000
HW_VERSION = 0x0AFE2811
BOOT_RAM_START = 0x200022C8
BOOTLOADER_PROJECT = Path("examples/dfu/secure_bootloader")


def replace_once(text, existing, replacement):
    require(text.count(existing) == 1, f"Unexpected Nordic SDK source near {existing[:60]!r}")
    return text.replace(existing, replacement)


def key_bytes(key):
    numbers = key.public_numbers()
    return numbers.x.to_bytes(32, "little") + numbers.y.to_bytes(32, "little")


def stage_sdk(sdk_zip, destination):
    with sdk_zip.open("rb") as handle:
        require(hashlib.file_digest(handle, "sha256").hexdigest() == SDK_SHA256,
                "Use the checksum-pinned Nordic nRF5 SDK 17.1.0 archive")
    prefixes = tuple(f"{SDK_DIRECTORY}/{path}" for path in
                     ("components/", "modules/", "external/", "integration/", str(BOOTLOADER_PROJECT) + "/", "license.txt"))
    with zipfile.ZipFile(sdk_zip) as archive:
        paths = [name for name in archive.namelist() if name.startswith(prefixes)]
        archive.extractall(destination, paths)
    return destination / SDK_DIRECTORY


def stage_ecc(repository, destination):
    if not repository.exists():
        repository.parent.mkdir(parents=True, exist_ok=True)
        command("git", "clone", "--quiet", "--depth", "1", "--branch", "v2.0", "--no-checkout", ECC_URL, repository)
    actual = git(repository, "rev-parse", "--verify", "refs/tags/v2.0^{commit}").decode().strip()
    require(actual == ECC_REVISION, "Unexpected micro-ecc v2.0 revision")
    destination.mkdir(exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(git(repository, "archive", ECC_REVISION))) as archive:
        members = archive.getmembers()
        require(all(member.isfile() or member.isdir() for member in members), "Unexpected micro-ecc archive entry")
        archive.extractall(destination, members)


def configure_target(sdk, public_key):
    base = sdk / BOOTLOADER_PROJECT
    target = base / "pca10056e_s112_ble"
    config = target / "config/sdk_config.h"
    settings = {
        "NRF_BL_APP_SIGNATURE_CHECK_REQUIRED": "1",
        "NRF_BL_APP_CRC_CHECK_SKIPPED_ON_GPREGRET2": "0",
        "NRF_BL_APP_CRC_CHECK_SKIPPED_ON_SYSTEMOFF_RESET": "0",
        "NRF_BL_DFU_ENTER_METHOD_BUTTON": "0",
        "NRF_BL_DFU_ENTER_METHOD_PINRESET": "0",
        "NRF_BL_DFU_ENTER_METHOD_GPREGRET": "1",
        "NRF_BL_DFU_ENTER_METHOD_BUTTONLESS": "0",
        "NRF_BL_DFU_ALLOW_UPDATE_FROM_APP": "0",
        "NRF_DFU_APP_DOWNGRADE_PREVENTION": "1",
        "NRF_DFU_APP_ACCEPT_SAME_VERSION": "0",
        "NRF_DFU_REQUIRE_SIGNED_APP_UPDATE": "1",
        "NRF_DFU_FORCE_DUAL_BANK_APP_UPDATES": "0",
        "NRF_DFU_APP_DATA_AREA_SIZE": "8192",
        "NRF_DFU_HW_VERSION": hex(HW_VERSION),
        "NRF_DFU_BLE_ADV_NAME": '"AFE-DFU"',
        "NRF_SDH_CLOCK_LF_SRC": "0",
        "NRF_SDH_CLOCK_LF_RC_CTIV": "16",
        "NRF_SDH_CLOCK_LF_RC_TEMP_CTIV": "2",
        "NRF_SDH_CLOCK_LF_ACCURACY": "1",
        "NRF_BL_DEBUG_PORT_DISABLE": "0",
        "NRF_FSTORAGE_PARAM_CHECK_DISABLED": "0",
    }
    text = config.read_text()
    for name, value in settings.items():
        text, count = re.subn(rf"(?m)^#define {name} .+$", f"#define {name} {value}", text)
        require(count == 1, f"Unexpected Nordic SDK configuration for {name}")
    config.write_text(text)
    (target / "config/custom_board.h").write_text("#define LEDS_NUMBER 0\n#define BUTTONS_NUMBER 0\n")

    # Retain Nordic's boot initialization and flash protection, omitting DK LEDs and buttons.
    main = base / "main.c"
    text = main.read_text()
    start = text.index("    switch (evt_type)")
    end = text.index("\n}", start)
    text = text[:start] + "    (void)evt_type;" + text[end:]
    main.write_text(replace_once(text, "    uint32_t ret_val;\n", """    uint32_t ret_val;

    if (NRF_FICR->INFO.PART != FICR_INFO_PART_PART_N52811 ||
        NRF_FICR->INFO.RAM != FICR_INFO_RAM_RAM_K24 ||
        NRF_FICR->INFO.FLASH != FICR_INFO_FLASH_FLASH_K192 ||
        NRF_FICR->CODEPAGESIZE != 4096 || NRF_FICR->CODESIZE != 48)
    {
        for (;;) { __WFE(); }
    }
"""))
    dfu = sdk / "components/libraries/bootloader/dfu"
    version = dfu / "nrf_dfu_ver_validation.c"
    text = version.read_text()
    start = text.index("    return ((p_init->has_type)", text.index("static bool fw_type_ok"))
    end = text.index("\n}", start)
    version.write_text(text[:start] + """    return p_init->has_type && p_init->type == DFU_FW_TYPE_APPLICATION &&
           p_init->sd_req_count == 1 && p_init->sd_req[0] == 0x126 &&
           !p_init->is_debug;
""" + text[end:])

    activation = dfu.parent / "nrf_bootloader_fw_activation.c"
    text = activation.read_text()
    start = text.rindex("/**", 0, text.index("static uint32_t sd_activate(void)"))
    end = text.index("static void flash_write_callback", start)
    text = text[:start] + text[end:]
    start = text.index("       case NRF_DFU_BANK_VALID_SD:")
    end = text.index("        case NRF_DFU_BANK_INVALID:", start)
    text = text[:start] + text[end:]
    text = replace_once(text, "    bool                                  sd_update = false;\n", "")
    start = text.index("        if (sd_update &&")
    end = text.index("\n        }", start) + len("\n        }\n")
    activation.write_text(text[:start] + text[end:])

    # The official validator checks the signed init and the boot signature.
    # Reject updates that try to select a different boot-validation method.
    validation = dfu / "nrf_dfu_validation.c"
    text = validation.read_text()
    prevalidate = text.index("nrf_dfu_result_t nrf_dfu_validation_prevalidate(void)")
    require("\n    if (signature_required(p_command->init.type))" in text[prevalidate:],
            "Nordic SDK init-packet signature check is missing")
    entry = text.index("    // Validate signature.", prevalidate)
    text = text[:entry] + """    if (p_command->init.boot_validation_count != 1 ||
        p_command->init.boot_validation[0].type != DFU_VALIDATION_TYPE_VALIDATE_ECDSA_P256_SHA256 ||
        p_command->init.boot_validation[0].bytes.size != NRF_CRYPTO_ECDSA_SECP256R1_SIGNATURE_SIZE)
    {
        return NRF_DFU_RES_CODE_INVALID_OBJECT;
    }

""" + text[entry:]
    validation.write_text(text)
    public = ", ".join(f"0x{byte:02x}" for byte in key_bytes(public_key))
    (base.parent / "dfu_public_key.c").write_text(
        f"#include <stdint.h>\nconst uint8_t pk[64] __attribute__((aligned(4))) = {{{public}}};\n")

    arm = target / "armgcc"
    makefile = arm / "Makefile"
    text = makefile.read_text().replace("-DBOARD_PCA10056", "-DBOARD_CUSTOM")
    text = text.replace("-DCONFIG_GPIO_AS_PINRESET", f"-DBOOTLOADER_START_ADDR={BOOT_START:#x}")
    text = text.replace("-DDEVELOP_IN_NRF52840", "")
    text = re.sub(r"(?m)^.*(?:micro_ecc_lib_nrf52\.a|liboberon_3\.0\.8\.a).*\n", "", text)
    text = replace_once(text, "SRC_FILES += \\\n", "SRC_FILES += \\\n  $(SDK_ROOT)/external/micro-ecc/micro-ecc/uECC.c \\\n")
    text = replace_once(text, "OPT = -Os -g3", "OPT = -Oz -g -flto")
    text = replace_once(text, "CFLAGS += -fno-builtin -fshort-enums", "CFLAGS += -fshort-enums")
    # Nordic's assembly startup copies .data, clears .bss and calls SystemInit before main.
    text = replace_once(text, "ASMFLAGS += -DSVC_INTERFACE_CALL_AS_NORMAL_FUNCTION",
                        "ASMFLAGS += -DSVC_INTERFACE_CALL_AS_NORMAL_FUNCTION -D__START=main -D__STARTUP_CLEAR_BSS")
    text = replace_once(text, "LDFLAGS += --specs=nano.specs", "LDFLAGS += -nostartfiles --specs=nano.specs")
    text = text.replace("-DuECC_OPTIMIZATION_LEVEL=3", "-DuECC_OPTIMIZATION_LEVEL=1 -DuECC_SUPPORTS_secp160r1=0 "
                        "-DuECC_SUPPORTS_secp192r1=0 -DuECC_SUPPORTS_secp224r1=0 -DuECC_SUPPORTS_secp256k1=0")
    makefile.write_text(text)
    link = arm / "secure_bootloader_gcc_nrf52.ld"
    link.write_text(replace_once(link.read_text(), "ORIGIN = 0x28000, LENGTH = 0x6000",
                                f"ORIGIN = {BOOT_START:#x}, LENGTH = {MBR_PARAMS - BOOT_START:#x}"))
    return arm


def compile_bootloader(sdk, public_key):
    root = configure_target(sdk, public_key)
    prefix = Path(shutil.which("arm-none-eabi-gcc")).parent
    subprocess.run(["make", "--no-print-directory", "-s", "-j4", f"GNU_INSTALL_ROOT={prefix}/",
                    "GNU_PREFIX=arm-none-eabi", "_build/nrf52811_xxaa_s112.out"],
                   cwd=root, env=arm_environment(), check=True, timeout=180)
    return root / "_build/nrf52811_xxaa_s112.out"


def boot_memory(elf):
    symbols = {fields[-1]: int(fields[0], 16) for line in command("arm-none-eabi-nm", elf).decode().splitlines()
               if len(fields := line.split()) == 3}
    start, heap, limit, top = (symbols[name] for name in ("__data_start__", "__HeapLimit", "__StackLimit", "__StackTop"))
    require(start == BOOT_RAM_START and start <= heap <= limit < top == 0x20006000, "Bootloader RAM map mismatch")
    return {"ramStart": start, "ramTop": top, "staticBytes": heap - start,
            "stackBytes": top - limit, "headroomBytes": limit - heap}
