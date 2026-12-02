#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
revision=7e3196193997bd6a4644610c41d54a76eff88760
if [ -f vendor/REVISION ] && [ "$(cat vendor/REVISION)" = "$revision" ]; then
    cp -R vendor/. build/
else
    if [ ! -d build/upstream/.git ]; then
        git clone -q https://github.com/tsl0922/EPD-nRF5 build/upstream
    fi
    git -C build/upstream archive "$revision" SDK GUI EPD Keil main.c main.h LICENSE | tar -x -C build
fi
cp -R device/. build/
cp core/time_engine.h core/profile.h core/lifetime.h core/picture_upload.h build/
python3 hardware_profiles/generate.py build/hardware_profile.h
(cd build && patch -s -p1 < ../sdk-config.patch)
cc -std=c11 -Os -D__HEAP_SIZE=2112 -Ibuild/GUI build/GUI/*.c emulator.c -o build/emulator
python3 preview.py --check
cc -std=c11 -Os -DAFE_LITE -Ibuild/GUI build/GUI/*.c emulator.c -o build/emulator-lite
python3 preview.py --check --emulator build/emulator-lite
cc -std=c11 -Wall -Wextra -Werror -Icore tests/core.c core/journal.c -o build/test-core
build/test-core
sha256sum -c tests/screenshots.sha256
cc -std=c11 -DS112 -Itests/mock -Icore tests/fds.c -o build/test-fds
build/test-fds
cc -std=c11 -Wall -Wextra -Werror -Icore -Ibuild tests/picture.c -o build/test-picture
build/test-picture
cc -std=c11 -Wall -Wextra -Werror -DAFE_LITE -Icore -Ibuild tests/picture.c -o build/test-picture-lite
build/test-picture-lite
