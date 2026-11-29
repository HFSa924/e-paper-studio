from PIL import Image
import subprocess
from pathlib import Path
for name in ('light','dark','hybrid','invalid','offline','month','digital','weather','status','radar'):
    data = subprocess.check_output(['./build/emulator', name])
    assert len(data) == 120000 and set(data) <= {0,1,2}
    image = Image.frombytes('P',(400,300),data)
    image.putpalette([255,255,255,0,0,0,190,0,0])
    image.save(Path('previews') / (name+'.png'))
