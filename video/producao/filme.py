from PIL import Image,ImageDraw,ImageFont
import numpy as np, math,subprocess as sp,imageio_ffmpeg as ff,sys
from functools import lru_cache
W,H=1080,1920
vio='#c2adff';ice='#83e6fa';white='#faf9ff';soft='#c2c1df';night='#15132b';mint='#83edbf'
y,x=np.mgrid[:H,:W]
g=np.exp(-((x-270)**2+(y-970)**2)/530000)
h=np.exp(-((x-980)**2+(y-1330)**2)/250000)
bg=Image.fromarray(np.stack([14+45*g+6*h,13+30*g+39*h,32+88*g+54*h],2).astype('uint8'))
rng=np.random.default_rng(32)
stars=rng.random((100,3))
@lru_cache(None)
def font(size,b):
 return ImageFont.truetype('/System/Library/Fonts/'+('Menlo' if b==11 else 'Avenir Next')+'.ttc',size,index=0 if b==11 else b)
def label(x,y,s,z,c=white,b=0,align='mm'):
 d.text((x,y),s,c,font(z,b),anchor=align)
def box(x,y,w,h,r=32,c='#201e39',edge='#64578e'):
 d.rounded_rectangle((x,y,x+w,y+h),r,c,edge,3)
def ease(t):return 1-(1-min(1,max(0,t)))**4
@lru_cache(None)
def bori(pose,w):
 a=Image.open('src/assets/branding/bori-'+pose+'.webp').convert('RGBA')
 return a.resize((w,round(a.height*w/a.width)),Image.Resampling.LANCZOS)
def mascot(pose,x,y,w):
 a=bori(pose,w);im.paste(a,(x-w//2,int(y-a.height/2+9*math.sin(3*t))),a)
def logo(x,y,z):
 for c,pts in zip(['8874C8','B7A5EE','9A86DA','D3C6FF','64B9D4','8874C8','60509D'],[[(3,10),(12,5),(12,39),(3,34)],[(3,10),(21,0),(36,9),(27,14),(21,10),(12,15)],[(36,9),(36,19),(30,22),(21,17),(27,14)],[(14,21),(21,17),(37,26),(28,31),(14,23)],[(37,26),(37,35),(21,44),(21,35)],[(3,34),(3,25),(21,35),(21,44)],[(3,25),(12,30),(12,15),(3,10)]]):
  d.polygon([(x+i*z,y+j*z) for i,j in pts],'#'+c)
def phone(Y,ok):
 box(240,Y,580,760,69,'#0b0a1b','#988dc0')
 box(256,Y+16,548,728,55,'#faf5ef',None)
 box(442,Y+32,176,39,22,'#0b0a1b',None)
 label(530,Y+132,'MINHA LOJA',36,night,0)
 d.line((300,Y+190,760,Y+190),'#d2cddd',3)
 label(305,Y+255,'Carrinho',50,night,0,'lm')
 box(305,Y+321,114,114,24,'#d7cafe',None)
 logo(322,Y+334,2)
 label(452,Y+350,'Adesivo BÓRAX',35,night,2,'lm')
 label(452,Y+406,'R$ 12,00',34,night,5,'lm')
 d.line((300,Y+495,760,Y+495),'#d2cddd',3)
 if ok:
  box(300,Y+563,460,106,25,'#5439a6',None)
  label(530,Y+616,'Finalizar compra',43)
 else:
  box(300,Y+563,504,106,25,'#5439a6',None)
  label(319,Y+616,'Finalizar comp',61,white,0,'lm')
  d.rectangle((803,Y+550,816,Y+680),'#0b0a1b')
  d.rounded_rectangle((288,Y+550,811,Y+682),27,outline='#ff695a',width=6)
titles=[('O botão não cabe','no celular?'),('Programe com IA','no seu Mac.'),('Abra o projeto.','Escolha o agente.'),('Descreva o ajuste.','Peça um plano.'),('Revise o plano','antes de executar.'),('Confira o código','linha por linha.'),('Teste em uma','tela emulada.'),('Seu projeto,','do pedido ao teste.')]
def frame(T):
 global im,d,t
 i=int(T//4);t=T%4
 im=bg.copy();d=ImageDraw.Draw(im)
 for a,b,c in stars:
  X=int(a*W);Y=int((b*H-12*T*c)%H);r=1+int(c*2)
  d.ellipse((X-r,Y-r,X+r,Y+r),'#766da5')
 for j in range(8):
  X=100+j*110
  box(X,148,98,6,3,'#484460',None)
  if j<=i:box(X,148,int(98*min(1,T/4-j)),6,3,ice,None)
 logo(94,204,1.6);label(180,242,'BÓRAX',48,white,0,'lm')
 label(970,243,['LOJA WEB','macOS','PROJETOS','CONVERSAS','PLANEJAR','ALTERAÇÕES','DEVICE LAB','macOS'][i],31,ice,11,'rm')
 for j,line in enumerate(titles[i]):
  label(530,404+j*111+int(65*(1-ease((t-.09*j)*2.4))),line, min(102,int(880/font(100,0).getlength(line)*100)),[white,vio][j])
 Y=675+int(57*(1-ease(t*1.9)))-int(32*t/4)
 if i in [0,6]:
  phone(Y,i==6)
  mascot('done' if i else 'thinking',818,Y+176,261)
 elif i in [1,7]:
  mascot('welcome' if i==1 else 'ready',530,Y+309,446 if i==1 else 485)
  logo(201,Y+689,3.6);label(617,Y+773,'BÓRAX',135)
 elif i==2:
  box(112,Y,836,228);d.polygon([(168,Y+67),(234,Y+67),(251,Y+84),(301,Y+84),(301,Y+167),(168,Y+167)],vio)
  label(345,Y+116,'minha-loja',60,white,0,'lm')
  for j,name in enumerate(['Claude Code','OpenAI Codex']):
   yy=Y+319+j*174;sel=t>1.55 and j==1
   box(112,yy,836,148,30,'#382e61' if sel else '#201e39',ice if sel else '#64578e')
   label(167,yy+76,name,53,white,2,'lm')
   d.ellipse((818,yy+47,872,yy+101),outline=ice,width=4)
   if sel:d.ellipse((830,yy+59,860,yy+89),ice)
  label(530,Y+784,'Cada projeto guarda suas conversas.',43,soft,2)
 elif i==3:
  mascot('working',530,Y+150,298)
  box(100,Y+287,860,489)
  n=int(t*33)
  for j,line in enumerate(['Faça o botão caber na','tela do celular sem','cortar o texto.']):
   label(154,Y+382+j*74,line[:max(0,n)],53,white,2,'lm');n-=len(line)
  box(151,Y+622,300,104,52,vio if t>2.25 else night)
  label(301,Y+674,'Planejar',44,night if t>2.25 else white)
  label(851,Y+674,'Codex',41,soft,2,'rm')
 elif i==4:
  box(100,Y+34,860,709)
  label(160,Y+127,'Plano sugerido',60,vio,0,'lm')
  for j,s in enumerate(['Ajustar a largura.','Reduzir a fonte.','Testar no celular.']):
   if t>.4+j*.44:
    label(162,Y+257+j*94,'0'+str(j+1),40,ice,11,'lm'); label(255,Y+257+j*94,s,49,white,2,'lm')
  box(155,Y+552,750,120,29,mint if t>2.65 else vio,None)
  label(530,Y+612,'Aprovar e executar' if t<2.65 else 'Plano aprovado',49,night)
 elif i==5:
  box(80,Y+60,900,650)
  label(140,Y+152,'carrinho.css',46,ice,11,'lm')
  for j,s in enumerate(['.comprar {','−  width: 480px;','+  width: 100%;','−  font-size: 24px;','+  font-size: 16px;','}']):
   if j in [2,4] and t<j*.43:continue
   yy=Y+269+74*j
   if 0<j<5:box(105,yy-34,850,68,8,'#422439' if j%2 else '#17383b',None)
   label(133,yy,s,43,white if j in [0,5] else '#ffacbb' if j%2 else mint,11,'lm')
  label(530,Y+812,'Compare as mudanças mesmo sem Git.',40,soft,2)
 label(530,1610,['Exemplo ilustrativo','Claude Code  /  OpenAI Codex','Demonstração ilustrativa','Demonstração ilustrativa','Demonstração ilustrativa','Demonstração ilustrativa','Demonstração ilustrativa','O que você vai criar?'][i],47 if i==7 else 34,ice if i==7 else soft,2)
 return im
if 'preview' in sys.argv:
 a=Image.new('RGB',(1200,1066))
 for i in range(8):a.paste(frame(i*4+3).resize((300,533)),(300*(i%4),533*(i//4)))
 a.save('/tmp/bx.jpg',quality=94)
else:
 frame(7).save('video/Capa.png')
 p=sp.Popen([ff.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r','24','-i','-','-i','/tmp/bx.wav','-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart','video/BORAX.mp4'],stdin=sp.PIPE)
 for j in range(768):p.stdin.write(frame(j/24).tobytes())
 p.stdin.close();sys.exit(p.wait())
