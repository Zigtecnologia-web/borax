import subprocess as sp
from imageio_ffmpeg import get_ffmpeg_exe
from PIL import Image
import re,sys
mp4,capa=(sys.argv[1:3]+['video/BORAX.mp4','video/Capa.png'][len(sys.argv[1:3]):])
assert Image.open(capa).size==(1080,1920)
log=sp.run([get_ffmpeg_exe(),'-xerror','-i',mp4,'-af','volumedetect','-f','null','-'],capture_output=True,text=True,check=True).stderr
for key in ('Duration: 00:00:32.00','Video: h264','1080x1920','24 fps','Audio: aac','48000 Hz'):
 assert key in log,key
assert re.search(r'frame=\s*768\b',log)
for name,lo,hi in [('mean_volume',-32,-10),('max_volume',-10,0)]:
 v=float(re.search(name+r': ([-.\d]+) dB',log)[1])
 print(name,v)
 assert lo<v<hi
print('MP4 e capa conferidos')
