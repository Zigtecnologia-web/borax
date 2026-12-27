from PIL import Image,ImageDraw,ImageFont
import numpy as np,math,subprocess as sp,imageio_ffmpeg as ff,sys,os,tempfile
from functools import lru_cache
# Vídeo "Bori e os pretendentes". O texto na tela não se apresenta como novela. Os rivais aparecem só pelo nome, sem logotipos.
W,H=1080,1920
vio='#c2adff';ice='#83e6fa';white='#faf9ff';soft='#c2c1df';night='#15132b';mint='#83edbf';rose='#ffacbb'
y,x=np.mgrid[:H,:W]
g=np.exp(-((x-270)**2+(y-970)**2)/530000)
h=np.exp(-((x-980)**2+(y-1330)**2)/250000)
bg=Image.fromarray(np.stack([14+45*g+6*h,13+30*g+39*h,32+88*g+54*h],2).astype('uint8'))
sad=Image.fromarray(np.stack([10+18*g,12+22*g,26+60*g],2).astype('uint8'))
rng=np.random.default_rng(32)
stars=rng.random((100,3))
rain=rng.random((140,3))
DUR=[3,5,5,5,3.5,3,3.5,4]
START=np.cumsum([0]+DUR)
FPS=24
@lru_cache(None)
def font(size,b):
 return ImageFont.truetype('/System/Library/Fonts/'+('Menlo' if b==11 else 'Avenir Next')+'.ttc',size,index=0 if b==11 else b)
def label(x,y,s,z,c=white,b=0,align='mm'):
 d.text((x,y),s,c,font(z,b),anchor=align)
def box(x,y,w,h,r=32,c='#201e39',edge='#64578e'):
 d.rounded_rectangle((x,y,x+w,y+h),r,c,edge,3)
def ease(t):return 1-(1-min(1,max(0,t)))**4
def wrap(s,z,b,maxw):
 lines=[''];
 for wd in s.split():
  test=(lines[-1]+' '+wd).strip()
  if font(z,b).getlength(test)<=maxw:lines[-1]=test
  else:lines.append(wd)
 return lines
@lru_cache(None)
def bori(pose,w):
 a=Image.open('src/assets/branding/bori-'+pose+'.webp').convert('RGBA')
 return a.resize((w,round(a.height*w/a.width)),Image.Resampling.LANCZOS)
def mascot(pose,x,y,w,amp=9):
 a=bori(pose,w);im.paste(a,(x-w//2,int(y-a.height/2+amp*math.sin(3*t))),a)
def logo(x,y,z):
 for c,pts in zip(['8874C8','B7A5EE','9A86DA','D3C6FF','64B9D4','8874C8','60509D'],[[(3,10),(12,5),(12,39),(3,34)],[(3,10),(21,0),(36,9),(27,14),(21,10),(12,15)],[(36,9),(36,19),(30,22),(21,17),(27,14)],[(14,21),(21,17),(37,26),(28,31),(14,23)],[(37,26),(37,35),(21,44),(21,35)],[(3,34),(3,25),(21,35),(21,44)],[(3,25),(12,30),(12,15),(3,10)]]):
  d.polygon([(x+i*z,y+j*z) for i,j in pts],'#'+c)
def balloon(x,y,w,text,start,fill,ink,tail,cps=34,z=46):
 """Balão com texto digitado a partir de start. tail: (x, 'up'|'down')."""
 if t<start:return 0
 lines=wrap(text,z,2,w-90);hh=60+66*len(lines)
 k=ease((t-start)*4);yy=y+int(30*(1-k))
 box(x,yy,w,hh,34,fill,None)
 tx,side=tail
 if side=='up':d.polygon([(tx-22,yy+2),(tx+22,yy+2),(tx-4,yy-34)],fill)
 else:d.polygon([(tx-22,yy+hh-2),(tx+22,yy+hh-2),(tx+6,yy+hh+36)],fill)
 n=int((t-start)*cps)
 for j,line in enumerate(lines):
  label(x+45,yy+63+66*j,line[:max(0,n)],z,ink,2,'lm');n-=len(line)+1
 return hh
def rival(Y,name,num):
 k=ease(t*2.2);X=100-int(500*(1-k))
 box(X,Y,560,150,36,'#2a2846','#7d74a8')
 d.ellipse((X+30,Y+30,X+120,Y+120),'#3b3763',soft,3)
 label(X+75,Y+75,name[0],52,white,0)
 label(X+150,Y+58,name,54,white,0,'lm')
 label(X+150,Y+108,'pretendente nº '+str(num),30,soft,2,'lm')
SCENES=[
 None,
 ('VS Code',1,'Bori, comigo você edita qualquer coisa.','Você merece todo o sucesso. Mas eu nasci pra ser a conversa.'),
 ('Cursor',2,'Eu tenho IA em cada linha.','Admiro muito. Mas prefiro o Claude Code e o Codex direto, pelos CLIs oficiais.'),
 ('Antigravity',3,'Meus agentes trabalham sozinhos.','Lindo. Mas aqui você vê o plano antes de liberar.'),
]
titles=[('Três pretendentes.','Um só Bori.'),('Chega o primeiro','pretendente...'),('Mal saiu o primeiro,','chega o segundo.'),('E o terceiro','não desiste.'),('Não é vocês.','Sou eu.'),('Até que alguém','bate à porta...'),('Foi amor à','primeira pasta.'),('BÓRAX','')]
def frame(T):
 global im,d,t
 i=int(np.searchsorted(START,T,'right')-1);i=min(i,7);t=T-START[i]
 im=(sad if i==4 else bg).copy();d=ImageDraw.Draw(im)
 for a,b,c in stars:
  X=int(a*W);Y=int((b*H-12*T*c)%H);r=1+int(c*2)
  d.ellipse((X-r,Y-r,X+r,Y+r),'#4a4670' if i==4 else '#766da5')
 if i==4:
  for a,b,c in rain:
   X=int(a*W);Y=int((b*H+900*T*(.7+c*.6))%H)
   d.line((X,Y,X-6,Y+38),'#5c6a9c',2)
 for j in range(8):
  X=100+j*110
  box(X,148,98,6,3,'#484460',None)
  if j<=i:box(X,148,int(98*min(1,(T-START[j])/DUR[j])),6,3,ice,None)
 logo(94,204,1.6);label(180,242,'BÓRAX',48,white,0,'lm')
 label(970,243,'macOS',31,ice,11,'rm')
 if i<7:
  for j,line in enumerate(titles[i]):
   label(530,404+j*111+int(65*(1-ease((t-.09*j)*2.4))),line,min(96,int(880/font(100,0).getlength(line)*100)),[white,vio][j])
 Y=640+int(57*(1-ease(t*1.9)))
 if i==0:
  d.ellipse((700,Y-10,880,Y+170),'#e9e4ff');d.ellipse((745,Y-30,925,Y+150),bg.getpixel((835,Y+60)))
  mascot('welcome',530,Y+430,470)
  label(530,Y+860,'Todos com respeito. Nenhum sim.',40,soft,2)
 elif i in (1,2,3):
  name,num,line,reply=SCENES[i]
  rival(Y,name,num)
  hh=balloon(100,Y+200,800,line,.45,'#efeafd',night,(170,'up'))
  balloon(180,Y+240+max(hh,190),800,reply,1.7,vio,night,(330,'down'))
  mascot('welcome' if i!=2 else 'thinking',330,Y+880,300)
  if t>1.7:label(520,Y+930,'Bori',44,ice,0,'lm')
 elif i==4:
  mascot('thinking',530,Y+380,400,4)
  label(530,Y+760,'Respeito todos vocês.',50,white,2)
  label(530,Y+840,'Mas meu lugar é outro.',50,soft,2)
 elif i==5:
  k=ease((t-.4)*1.6);X=int(112+700*(1-k))
  box(X,Y+40,836,228,32,'#201e39',ice if t>1.3 else '#64578e')
  d.polygon([(X+56,Y+107),(X+122,Y+107),(X+139,Y+124),(X+189,Y+124),(X+189,Y+207),(X+56,Y+207)],vio)
  label(X+233,Y+156,'meu-projeto',60,white,0,'lm')
  mascot('ready' if t>1.3 else 'attention',530,Y+620,360)
  if t>1.6:label(530,Y+880,'Toc, toc.',52,ice,0)
 elif i==6:
  mascot('working',530,Y+130,280)
  box(100,Y+300,860,500)
  for j,s in enumerate(['Abre o projeto.','Escolhe o agente.','Revisa linha por linha.','Testa no Device Lab.']):
   if t>.3+j*.55:
    label(162,Y+390+j*105,'0'+str(j+1),40,ice,11,'lm');label(255,Y+390+j*105,s,50,white,2,'lm')
 else:
  mascot('done',530,Y+230,440)
  logo(201,Y+520,3.6);label(617,Y+604,'BÓRAX',135)
  label(530,Y+800,'Seu projeto, do pedido ao teste.',46,white,2)
  if t>1:label(530,Y+880,'Qual seria seu primeiro pedido?',38,ice,2)
 label(530,1790,'VS Code, Cursor e Antigravity são marcas de seus titulares. Sem afiliação.' if i==7 else 'Ficção ilustrativa',26 if i==7 else 32,soft,2)
 if i==7:label(530,1835,'Demonstração ilustrativa da versão em desenvolvimento.',26,soft,2)
 return im
if __name__=='__main__':
 if 'preview' in sys.argv:
  a=Image.new('RGB',(1200,1066))
  for i in range(8):a.paste(frame(START[i]+DUR[i]-.3).resize((300,533)),(300*(i%4),533*(i//4)))
  a.save(os.path.join(tempfile.gettempdir(),'bxn.jpg'),quality=94)
 else:
  frame(31.5).save('video/Capa-novela.png')
  p=sp.Popen([ff.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r',str(FPS),'-i','-','-i',os.path.join(tempfile.gettempdir(),'bxn.wav'),'-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart','video/NOVELA.mp4'],stdin=sp.PIPE)
  for j in range(32*FPS):p.stdin.write(frame(j/FPS).tobytes())
  p.stdin.close();sys.exit(p.wait())
