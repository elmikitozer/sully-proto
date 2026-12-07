"""Clean the extra poses of Sully (data/brand/poses/*.png, generated with ChatGPT from the logo) into public/brand/dog-<pose>.webp.
Needs numpy, scipy, pillow. Run from anywhere: python3 tools/brand_poses.py"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
names=['wave','trot','point','proud','sleep']
REPO=os.path.abspath(os.path.join(os.path.dirname(__file__),'..')); out=os.path.join(REPO,'public','brand')
for n in names:
  im=np.asarray(Image.open(os.path.join(REPO,'data','brand','poses',n+'.png')).convert('RGBA')).astype(float)
  a=im[...,3].copy()
  a[a<16]=0; a[a>235]=255
  solid=a>128; lab,k=ndi.label(solid); sz=ndi.sum(solid,lab,range(1,k+1)); keep=lab==(np.argmax(sz)+1)
  keep=ndi.binary_fill_holes(keep); keep=ndi.binary_dilation(keep,iterations=2)
  a=a*keep
  # pull light halo pixels on the edge towards the neighbouring fur colour by eroding 1px of soft edge
  im[...,3]=a
  img=Image.fromarray(im.astype(np.uint8),'RGBA'); img=img.crop(img.getbbox())
  w=360; img=img.resize((w,round(img.height*w/img.width)),Image.LANCZOS)
  img.save(f'{out}/dog-{n}.webp',quality=88,method=6); print(n,img.size)
