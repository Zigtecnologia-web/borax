import numpy as np,wave
sr=48000
a=np.zeros(sr*32)
rng=np.random.default_rng(27)
def add(at,d,n,v,kind='bell'):
 i=round(at*sr)
 t=np.arange(min(int(d*sr),len(a)-i))/sr
 p=2*np.pi*440*2**((n-69)/12)*t
 if kind=='bell': y=(np.sin(p+.55*np.sin(2*p)*np.exp(-6*t))+.25*np.sin(p*2.003))*np.exp(-3*t)
 if kind=='pad': y=(np.sin(p)+np.sin(1.002*p))*.5*np.sin(np.pi*t/d)**2
 if kind=='bass': y=(np.sin(p)+.2*np.sin(2*p))*np.exp(-2*t)
 if kind=='kick': y=np.sin(2*np.pi*(54*t-2*np.exp(-40*t)))*np.exp(-15*t)
 if kind=='hat': y=np.diff(rng.normal(size=len(t)+1))*np.exp(-55*t)
 if kind=='snap': y=(rng.normal(size=len(t))+.5*np.sin(p))*np.exp(-25*t)
 a[i:i+len(t)]+=v*y*np.minimum(t*450,1)*np.minimum((d-t)*45,1)
for b in range(16):
 s=b*2
 root,*ch=[[38,57,61,64,66],[33,56,59,61,64],[37,56,59,64,68],[35,54,57,61,64]][b%4]
 if b==15: root,*ch=[33,57,61,64,71]
 for n in ch:add(s,2.6,n,.065,'pad')
 add(s,1.8,root,.25,'bass')
 for j,k in enumerate([1,2,0,3] if b%2==0 else [2,1,3,0]):
  at=s+[0,.375,.75,1.5][j]
  if b==15 and j>0:break
  add(at,1.4,ch[k]+12,.118)
  if at<31:add(at+.375,.9,ch[k]+12,.035)
 if 1<b<15:
  for t in [0,1,1.75] if b%2 else [0,.75,1]:add(s+t,.35,0,.39,'kick')
  for t in [.5,1.5]:add(s+t,.24,76,.096,'snap')
  for j in range(8):add(s+.25*j,.11,0,.035 if j%2 else .014,'hat')
a*=np.clip((32-np.arange(len(a))/sr)/1.4,0,1)
with wave.open('/tmp/bx.wav','wb') as w:
 w.setparams((1,2,sr,0,'NONE','NONE'));w.writeframes((a*28500/max(abs(a))).astype('<i2').tobytes())
