import numpy as np,wave,os,tempfile
# Trilha sintetizada da novela: drama em tom menor, golpe dramático na cena 5 e virada em tom maior.
sr=48000
a=np.zeros(sr*32)
rng=np.random.default_rng(41)
def add(at,d,n,v,kind='bell'):
 i=round(at*sr)
 t=np.arange(min(int(d*sr),len(a)-i))/sr
 p=2*np.pi*440*2**((n-69)/12)*t
 if kind=='bell': y=(np.sin(p+.55*np.sin(2*p)*np.exp(-6*t))+.25*np.sin(p*2.003))*np.exp(-3*t)
 if kind=='pad': y=(np.sin(p)+np.sin(1.003*p)+.3*np.sin(2.001*p))*.45*np.sin(np.pi*t/d)**2
 if kind=='bass': y=(np.sin(p)+.2*np.sin(2*p))*np.exp(-2*t)
 if kind=='hit': y=(np.sin(p)+.5*np.sin(1.5*p)+.4*rng.normal(size=len(t))*np.exp(-30*t))*np.exp(-2.2*t)
 if kind=='kick': y=np.sin(2*np.pi*(54*t-2*np.exp(-40*t)))*np.exp(-15*t)
 if kind=='hat': y=np.diff(rng.normal(size=len(t)+1))*np.exp(-55*t)
 if kind=='snap': y=(rng.normal(size=len(t))+.5*np.sin(p))*np.exp(-25*t)
 a[i:i+len(t)]+=v*y*np.minimum(t*450,1)*np.minimum((d-t)*45,1)
# 0 a 18 s: drama em lá menor, arpejo lento e batida contida
drama=[[45,57,60,64],[41,57,60,65],[48,55,60,64],[40,56,59,64]]
for b in range(9):
 s=b*2;root,*ch=drama[b%4]
 for n in ch:add(s,2.5,n,.07,'pad')
 add(s,1.9,root,.22,'bass')
 for j,k in enumerate([0,1,2,1]):add(s+.5*j,1.2,ch[k]+12,.09)
 if b>0:
  add(s,.35,0,.28,'kick');add(s+1,.24,74,.06,'snap')
# 18 s: golpe dramático de novela, três notas descendentes
for j,n in enumerate([45,44,40]):add(18+.42*j,1.6 if j==2 else .5,n,.5,'hit')
# 19,5 a 21,5 s: silêncio triste, só o pad
add(19.6,2.2,57,.06,'pad');add(19.6,2.2,60,.05,'pad');add(19.6,2.2,64,.05,'pad')
# 21,5 a 32 s: virada em ré maior com batida
happy=[[38,57,62,66],[43,59,62,67],[45,57,61,64],[38,57,62,66]]
for b in range(6):
 s=21.5+b*1.75;root,*ch=happy[b%4]
 for n in ch:add(s,2.2,n,.06,'pad')
 add(s,1.5,root,.24,'bass')
 for j,k in enumerate([0,1,2,1]):add(s+.4375*j,1,ch[k]+12,.11)
 if b<5:
  for t in [0,.875]:add(s+t,.35,0,.37,'kick')
  add(s+.4375,.24,76,.09,'snap');add(s+1.3125,.24,76,.09,'snap')
  for j in range(8):add(s+.21875*j,.11,0,.03 if j%2 else .012,'hat')
add(30.25,1.7,74,.12);add(30.25,1.7,78,.1);add(30.25,1.7,81,.1)
a*=np.clip((32-np.arange(len(a))/sr)/1.2,0,1)
with wave.open(os.path.join(tempfile.gettempdir(),'bxn.wav'),'wb') as w:
 w.setparams((1,2,sr,0,'NONE','NONE'));w.writeframes((a*28500/max(abs(a))).astype('<i2').tobytes())
