"""Build research ELF from the pinned nRF52811 Keil source manifest with GCC."""
import os, subprocess, xml.etree.ElementTree as ET
from pathlib import Path

os.chdir(Path(__file__).resolve().parent / 'build')
target=ET.parse('Keil/EPD-nRF52.uvprojx').find('.//Target')
controls=target.find('.//Cads/VariousControls')
def path(name):
    return str(Path('Keil') / name.replace('\\','/'))
flags=['-mcpu=cortex-m4','-mthumb','-mfloat-abi=soft','-Os','-g','-ffunction-sections','-fdata-sections','-fno-strict-aliasing','-fshort-enums','-std=gnu11']
flags += ['-D'+v for v in controls.findtext('Define').split()]
flags += ['-I'+path(v) for v in controls.findtext('IncludePath').split(';') if v]
sdk=Path('SDK/17.1.0_ddde560')
mdk=sdk/'modules/nrfx/mdk'
flags+=['-flto','-I'+str(mdk),'-I'+str(sdk/'components/toolchain/cmsis/include')]
out=Path('arm')
out.mkdir(exist_ok=True)
objects=[]
for item in target.findall('.//FilePath'):
    src=path(item.text)
    if src.endswith('arm_startup_nrf52811.s'): src=str(mdk/'gcc_startup_nrf52811.S')
    src=src.replace('app_error_handler_keil.c','app_error_handler_gcc.c').replace('Syscalls_KEIL.c','Syscalls_GCC.c')
    if not src.endswith(('.c','.S')): continue
    obj=out/(Path(src).stem+'.o')
    subprocess.run(['arm-none-eabi-gcc',*flags,'-c',src,'-o',obj],check=True)
    objects.append(obj)
# Candidate layout derived from the upstream bootloader and FDS configuration.
layout=out/'research.ld'
layout.write_text((sdk/'gcc_nrf52.ld').read_text().replace('LENGTH = 0x17000','LENGTH = 0xe000'))
subprocess.run(['arm-none-eabi-gcc','-flto','-Os',*flags[:3],'--specs=nano.specs','-T',layout,'-L'+str(mdk),'-Wl,--gc-sections,-Map=arm/research.map',*objects,'-o',out/'research.elf'],check=True)
subprocess.run(['arm-none-eabi-size',out/'research.elf'],check=True)
subprocess.run([os.sys.executable,Path(__file__).resolve().with_name('memory.py')],check=True)
