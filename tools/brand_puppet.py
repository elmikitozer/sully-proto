import numpy as np
from PIL import Image, ImageDraw, ImageFilter
B='/home/user/sully-proto/public/brand/'
def mask(size, poly, blur=0.9):
  m=Image.new('L',size,0); ImageDraw.Draw(m).polygon(poly,fill=255); return np.asarray(m.filter(ImageFilter.GaussianBlur(blur)))/255.
def ell(size, box, blur=3):
  m=Image.new('L',size,0); ImageDraw.Draw(m).ellipse(box,fill=255); return np.asarray(m.filter(ImageFilter.GaussianBlur(blur)))/255.
src=Image.open(B+'dog-wave.webp').convert('RGBA'); D=np.asarray(src).astype(float); size=src.size
body=D.copy()
parts={
 'tail': ([(0,250),(84,250),(84,268),(64,292),(60,330),(66,372),(74,412),(0,420)], (46,370,96,425)),
 'arm':  ([(296,236),(305,166),(362,166),(362,232),(340,262),(316,272),(296,268)], (282,236,330,282)),
 'jaw':  ([(215,170),(228,180),(250,183),(268,178),(276,170),(284,178),(281,205),(268,223),(245,223),(231,213),(221,195)], None),
}
for name,(poly,root) in parts.items():
  M=mask(size,poly)
  L=D.copy(); L[...,3]*=M
  Image.fromarray(L.astype(np.uint8)).save(B+f'talk-{name}.webp',quality=92)
  keep=ell(size,root) if root else 0
  from scipy import ndimage as ndi
  hard=ndi.binary_erosion(M>0.99,iterations=2)
  body[...,3]*=np.maximum(1-hard, keep*1.0)
  if name=='jaw':
    # behind the jaw: the inside of the mouth, so opening it shows a dark mouth, not a hole
    hole=mask(size,[(215,170),(228,180),(250,183),(268,178),(276,170),(280,182),(270,198),(250,200),(230,192)],1.2)
    col=np.array([62,16,18.])
    body[...,:3]=body[...,:3]*(1-hole[...,None])+col*hole[...,None]
    body[...,3]=np.maximum(body[...,3],hole*255)
Image.fromarray(body.astype(np.uint8)).save(B+'talk-body.webp',quality=92)
print(size)
