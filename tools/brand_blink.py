import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
body=np.asarray(Image.open('/home/user/sully-proto/public/brand/dog-body.webp').convert('RGBA'))
H,W=body.shape[:2]; S=4  # work at 4x for smooth lines
rgb=cv2.cvtColor(body[...,:3],cv2.COLOR_RGB2BGR)
big=cv2.resize(rgb,(W*S,H*S),interpolation=cv2.INTER_CUBIC)
eyes={'near':((235,121),(20,19),(-14,4,14,4,7)),'far':((274,117),(7,11),(-6,3,5,3,3))}
def make(which):
  img=big.copy(); mask=np.zeros(img.shape[:2],np.uint8)
  for k in which:
    (cx,cy),(rx,ry),_=eyes[k]; cv2.ellipse(mask,(cx*S,cy*S),(rx*S,ry*S),0,0,360,255,-1)
  img=cv2.inpaint(img,mask,8*S,cv2.INPAINT_TELEA)
  img=cv2.GaussianBlur(img,(0,0),1.2*S) if False else img
  for k in which:
    (cx,cy),_,(x0,dy0,x1,dy1,sag)=eyes[k]
    pts=[]
    for t in np.linspace(0,1,40):
      x=cx+x0+(x1-x0)*t; y=cy+dy0+sag*4*t*(1-t)
      pts.append((int(x*S),int(y*S)))
    cv2.polylines(img,[np.array(pts)],False,(20,30,58),int(2.6*S),cv2.LINE_AA)
    # two little lashes at the outer end
    ex,ey=pts[0]; cv2.line(img,(ex,ey),(ex-3*S,ey-2*S),(20,30,58),int(2*S),cv2.LINE_AA)
  small=cv2.resize(img,(W,H),interpolation=cv2.INTER_AREA)
  m=cv2.resize(mask,(W,H),interpolation=cv2.INTER_AREA)
  m=cv2.dilate(m,np.ones((3,3),np.uint8)); m=cv2.GaussianBlur(m,(0,0),1.5)
  out=np.dstack([cv2.cvtColor(small,cv2.COLOR_BGR2RGB),np.minimum(m.astype(np.uint16)*2,255).astype(np.uint8)])
  out[...,3]=np.minimum(out[...,3],body[...,3])
  return Image.fromarray(out,'RGBA')
for name,which in [('blink',['near','far']),('wink',['near'])]:
  o=make(which); o.save(f'/home/user/sully-proto/public/brand/dog-{name}.webp',quality=92)
  b=Image.open('/home/user/sully-proto/public/brand/dog-body.webp').convert('RGBA'); b.alpha_composite(o)
  c=Image.new('RGBA',b.size,(13,16,51,255)); c.alpha_composite(b); c.crop((150,40,319,200)).resize((169*3,160*3)).convert('RGB').save(f'/tmp/brand/pv-{name}.png')
