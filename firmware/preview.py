import argparse
import subprocess
from pathlib import Path

from PIL import Image


def main():
    parser = argparse.ArgumentParser(description='Render the firmware preview fixtures')
    parser.add_argument('--check', action='store_true', help='compare decoded pixels with the checked-in PNGs')
    parser.add_argument('--emulator', type=Path, default=Path('build/emulator'))
    args = parser.parse_args()
    baseline = Path('previews')
    output = Path('build/previews') if args.check else baseline
    output.mkdir(parents=True, exist_ok=True)
    for name in ('light', 'dark', 'hybrid', 'invalid', 'offline', 'month', 'digital', 'weather', 'status', 'radar'):
        data = subprocess.check_output([args.emulator, name])
        if len(data) != 120000 or not set(data) <= {0, 1, 2}:
            raise SystemExit(f'{name}: invalid 400 × 300 BWR render')
        image = Image.frombytes('P', (400, 300), data)
        image.putpalette([255, 255, 255, 0, 0, 0, 190, 0, 0])
        filename = name + '.png'
        image.save(output / filename)
        if args.check:
            with Image.open(baseline / filename) as expected:
                if image.size != expected.size or image.convert('RGB').tobytes() != expected.convert('RGB').tobytes():
                    raise SystemExit(f'{name}: rendered pixels differ from the baseline')
            print(f'{name}: pixels match')


if __name__ == '__main__':
    main()
