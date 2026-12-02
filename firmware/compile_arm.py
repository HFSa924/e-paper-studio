"""Build a candidate nRF52811 application from the pinned Keil manifest."""

import argparse
import os
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SDK = Path("SDK/17.1.0_ddde560")
CPU = ("-mcpu=cortex-m4", "-mthumb", "-mfloat-abi=soft")


def keil_path(path):
    return str(Path("Keil") / path.replace("\\", "/"))


def arm_environment():
    env = os.environ.copy()
    for name in ("C_INCLUDE_PATH", "LIBRARY_PATH"):
        if "AFE_ARM_" + name in env:
            env[name] = env["AFE_ARM_" + name]
    return env


def compile_application(source, *, lite=False, reference_layout=False, hardware_startup=False):
    source = source.resolve()
    targets = ET.parse(source / "Keil/EPD-nRF52.uvprojx").findall(".//Target")
    target, = (entry for entry in targets if entry.findtext("TargetName") == "nRF52811_xxAA")
    if target.findtext("./TargetOption/TargetCommonOption/Device") != "nRF52811_xxAA":
        raise ValueError("Keil target device changed")
    controls = target.find(".//Cads/VariousControls")
    mdk = SDK / "modules/nrfx/mdk"
    flags = [
        *CPU, "-Oz", "-g", "-ffunction-sections", "-fdata-sections", "-fno-strict-aliasing",
        "-fshort-enums", "-std=gnu11", "-flto", "-I" + str(mdk), "-I" + str(SDK / "components/toolchain/cmsis/include"),
    ]
    defines = controls.findtext("Define").split()
    if hardware_startup:
        # The Keil target also supports DK emulation, whose startup can write UICR.
        defines = [value for value in defines if value not in {"CONFIG_GPIO_AS_PINRESET", "DEVELOP_IN_NRF52840"}]
    if lite:
        # The SSD1619 renderer has a static strip and does not use the Keil GUI heap.
        defines = [value for value in defines if not value.startswith("__HEAP_SIZE=")]
        defines.extend(("AFE_LITE=1", "__HEAP_SIZE=4096"))
    flags += ["-D" + value for value in defines]
    flags += ["-I" + keil_path(path) for path in controls.findtext("IncludePath").split(";") if path]
    env = arm_environment()

    def gcc(*args):
        subprocess.run(["arm-none-eabi-gcc", *args], check=True, cwd=source, env=env)

    out = Path("arm")
    (source / out).mkdir(exist_ok=True)
    objects = []
    for index, item in enumerate(target.findall(".//FilePath")):
        path = keil_path(item.text)
        if path.endswith("arm_startup_nrf52811.s"):
            path = str(mdk / "gcc_startup_nrf52811.S")
        path = path.replace("app_error_handler_keil.c", "app_error_handler_gcc.c")
        path = path.replace("Syscalls_KEIL.c", "Syscalls_GCC.c")
        if not path.endswith((".c", ".S")):
            continue
        if lite and Path(path).name in {"UC81xx.c", "JD796xx.c"}:
            continue
        obj = out / f"{index:03d}-{Path(path).stem}.o"
        gcc(*flags, "-frandom-seed=" + path, "-c", path, "-o", obj)
        objects.append(obj)

    layout = out / "research.ld"
    linker = (source / SDK / "gcc_nrf52.ld").read_text()
    if linker.count("LENGTH = 0x17000") != 1:
        raise ValueError("Unexpected upstream application layout")
    if not reference_layout:
        linker = linker.replace("LENGTH = 0x17000", "LENGTH = 0xe000")
    (source / layout).write_text(linker)
    elf = out / "research.elf"
    gcc("-flto", "-Oz", *CPU, "--specs=nano.specs", "-T", layout, "-L" + str(mdk),
        "-Wl,--gc-sections,-Map=arm/research.map", *objects, "-o", elf)
    subprocess.run(["arm-none-eabi-size", elf], check=True, cwd=source)
    return source / elf


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--reference-layout", action="store_true")
    args = parser.parse_args()
    if args.reference_layout and args.source is None:
        parser.error("Use a separate reference source tree for the upstream linker layout")
    compile_application(args.source or ROOT / "build", reference_layout=args.reference_layout)
    if args.source is None:
        subprocess.run([sys.executable, ROOT / "memory.py"], check=True)


if __name__ == "__main__":
    main()
