"""Cut the Sully logo (data/brand/logo.jpg, flat image on navy) into the app's brand assets in public/brand/.
Needs numpy, scipy, pillow. Run from the repo root: python3 tools/brand_assets.py
The dog is split into body + tail so the tail can wag; the tail root stays in the body so no gap shows."""
import os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
os.makedirs("/tmp/brand", exist_ok=True)
os.chdir("/tmp/brand")
import shutil; shutil.copy(os.path.join(os.path.dirname(__file__), "..", "data", "brand", "logo.jpg"), "logo.jpg")

# 1. Dog cut-out
im=np.asarray(Image.open('logo.jpg').convert('RGB')).astype(float)
x0,y0,x1,y1=440,280,790,700
c=im[y0:y1,x0:x1]
# local background: median of border ring of a wider area
bg=np.array([13,16,51.])
d=np.sqrt(((c-bg)**2).sum(-1))
t0,t1=14,40
a=np.clip((d-t0)/(t1-t0),0,1)
# largest component of solid-ish mask
m=a>0.5
lab,n=ndi.label(m); sizes=ndi.sum(m,lab,range(1,n+1)); keep=lab==(np.argmax(sizes)+1)
keep=ndi.binary_fill_holes(keep)
keep=ndi.binary_dilation(keep,iterations=3)
a=a*keep
a[ndi.binary_fill_holes(a>0.5)]=np.maximum(a[ndi.binary_fill_holes(a>0.5)],1)  # holes inside solid
# unmix bg
A=a[...,None]
fg=np.where(A>0.02,(c-bg*(1-A))/np.maximum(A,1e-3),0)
fg=np.clip(fg,0,255)
out=np.dstack([fg,a*255]).astype(np.uint8)
img=Image.fromarray(out,'RGBA')
bb=img.getbbox(); img=img.crop(bb); print(bb,img.size)
img.save('dog.png')
# 2. Body / tail split
dog=Image.open('dog.png'); w,h=dog.size
poly=[(0,230),(84,230),(86,300),(82,330),(88,360),(90,404),(0,404)]
m=Image.new('L',(w,h),0); ImageDraw.Draw(m).polygon(poly,fill=255); m=m.filter(ImageFilter.GaussianBlur(1.2))
M=np.asarray(m)/255.
D=np.asarray(dog).astype(float)
tail=D.copy(); tail[...,3]*=M
body=D.copy(); body[...,3]*=(1-M)
# keep the tail root in the body too so no gap appears when the tail swings
root=Image.new('L',(w,h),0); ImageDraw.Draw(root).ellipse((58,345,100,404),fill=255); root=root.filter(ImageFilter.GaussianBlur(4))
R=np.asarray(root)/255.
body[...,3]=np.maximum(body[...,3], D[...,3]*M*R)
Image.fromarray(tail.astype(np.uint8)).save('dog-tail.png')
Image.fromarray(body.astype(np.uint8)).save('dog-body.png')
print(w,h)
# 3. Wordmark, plane, icons
im=np.asarray(Image.open('logo.jpg').convert('RGB')).astype(float)
bg=np.array([13,16,51.])
out=REPO+'/public/brand/'
def cut(x0,y0,x1,y1,t0=14,t1=40):
  c=im[y0:y1,x0:x1]; d=np.sqrt(((c-bg)**2).sum(-1)); a=np.clip((d-t0)/(t1-t0),0,1); A=a[...,None]
  fg=np.clip(np.where(A>0.02,(c-bg*(1-A))/np.maximum(A,1e-3),0),0,255)
  img=Image.fromarray(np.dstack([fg,a*255]).astype(np.uint8),'RGBA'); bb=img.getbbox(); return img.crop(bb),(x0+bb[0],y0+bb[1])
pos={}
wm,o=cut(280,735,980,1000); wm.save(out+'wordmark.webp',quality=90); pos['wordmark']=[*o,*wm.size]
pl,o=cut(845,605,955,690)
import scipy.ndimage as ndi
A=np.asarray(pl).copy(); lab,n=ndi.label(A[...,3]>40); big=np.argmax(ndi.sum(A[...,3]>40,lab,range(1,n+1)))+1; keep=ndi.binary_dilation(lab==big,iterations=2); A[...,3]=A[...,3]*keep; pl=Image.fromarray(A); bb=pl.getbbox(); pl=pl.crop(bb); o=(o[0]+bb[0],o[1]+bb[1]); pl.save(out+'plane.webp',quality=92); pos['plane']=[*o,*pl.size]
for n in ['dog','dog-body','dog-tail']:
  Image.open(n+'.png').save(out+n+'.webp',quality=90,method=6)
pos['dog']=[453,290,319,404]
print(pos)
# icons: head on navy
dog=Image.open('dog.png')
head=dog.crop((60,0,319,232))  # cap + head
for s,name in [(180,'apple-touch-icon.png'),(64,'favicon.png'),(512,'icon-512.png')]:
  c=Image.new('RGBA',(s,s),(13,16,51,255)); hh=head.copy(); k=s*0.86/max(hh.size); hh=hh.resize((round(hh.width*k),round(hh.height*k)),Image.LANCZOS)
  c.alpha_composite(hh,((s-hh.width)//2,(s-hh.height)//2+round(s*0.03))); c.convert('RGB').save(REPO+'/public/brand/'+name)
head.save(out+'head.webp',quality=90)
