"""Generate the nRF52811 defaults from the profile used by Studio."""
import json
import sys
from pathlib import Path

source = Path(__file__).parent / 'nrf52811-ssd1619-bwr.json'
profile = json.loads(source.read_text())
config = bytes.fromhex(profile['fullConfiguration'])
assert len(config) == 13 and config[7] == profile['panel']['modelId']
assert bytes.fromhex(profile['miniProgramGpio']) == config[:7] + bytes((config[10], config[9]))
pins = ', '.join(f'0x{value:02X}' for value in config[:11])
Path(sys.argv[1]).write_text(f"""/* Generated from nrf52811-ssd1619-bwr.json. */
#ifndef AFE_HARDWARE_PROFILE_H
#define AFE_HARDWARE_PROFILE_H
#define EPD_CFG_52811 {{{pins}}}
#define AFE_PANEL_BYTES {((profile['panel']['width'] + 7) // 8) * profile['panel']['height']}u
#endif
""")
