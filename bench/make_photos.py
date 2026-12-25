"""Renders 24 photos of pages with known text: curled, tilted, shadowed, on four kinds of table.

    python3 bench/make_photos.py bench/out/photos

Needs numpy, scipy, opencv-python, pillow and the Liberation fonts.
"""
import numpy as np, cv2, random, json, os, sys
from PIL import Image, ImageDraw, ImageFont
from scipy.interpolate import LinearNDInterpolator
out=sys.argv[1]; os.makedirs(out,exist_ok=True)
TXT="""The harbour office opens at seven and closes when the last boat is tied up. Every crew signs the book on the way in and again on the way out, so that nobody is left on the water after dark. If the weather turns, the red lamp above the door is lit and no boat may leave until it is put out.
Ropes are to be coiled and dried before they are stored. A wet rope kept in a closed locker will rot within a season and cannot be trusted with a load. Report any frayed line to the yard, and cut it in two so that it is not used again by mistake.
Fuel is sold from the north pump between eight and noon. Payment is taken in the office and not on the quay. Keep the receipt, because the tax on fuel used for fishing can be claimed back at the end of each quarter with the form on the back wall.
Visitors may park behind the ice house for up to two hours. The gate is locked at nine in the evening and the key is held by the night watch. Dogs are welcome on the lower path but must be kept away from the drying racks and the scales.
Lost property is kept for ninety days. Tools with a name on them are returned to the owner, and everything else is sold at the spring market to pay for new lamps and paint. The harbour master thanks you for your care and wishes you fair winds."""
F={'serif':'/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf','sans':'/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'}
def page(kind,rng,W=1654,H=2339):
    if kind=='receipt': W,H=800,2200
    col={'white':(250,250,248),'cream':(243,232,205),'yellow':(250,240,160),'receipt':(246,246,246),'colour':(250,250,250),'sparse':(249,249,250)}[kind]
    im=Image.new('RGB',(W,H),col); d=ImageDraw.Draw(im); gt=[]
    f=ImageFont.truetype(F[rng.choice(["serif","sans"])],38 if kind!='receipt' else 32); m=170 if kind!='receipt' else 60; y=150
    h=ImageFont.truetype(F['sans'].replace('Regular','Bold'),58 if kind!='receipt' else 44)
    ink=(25,25,30)
    t='Harbour rules and hours'; d.text((m,y),t,font=h,fill=(170,30,40) if kind=='colour' else ink); gt.append(t); y+=110
    if kind=='colour':
        d.rectangle((m,y,W-m,y+190),fill=(28,84,140)); d.text((m+40,y+60),'Read this page before you sail',font=h,fill=(255,255,255)); gt.append('Read this page before you sail'); y+=240
        g=np.linspace(0,1,500); gy=np.linspace(0,1,360)[:,None]
        a=np.stack([120+100*np.sin(6*g+3*gy),110+90*gy+0*g,150+80*np.cos(5*g*gy*2)],-1)+np.random.RandomState(1).randn(360,500,1)*8
        im.paste(Image.fromarray(np.clip(a,0,255).astype('uint8')),(W-m-500,y)); y+=400
    paras=TXT.split('\n')
    if kind=='sparse': paras=paras[:1]
    for p in paras:
        line=''
        for w in p.split():
            if d.textlength(line+' '+w,font=f)>W-2*m:
                if y>H-150: break
                d.text((m,y),line.strip(),font=f,fill=ink); gt.append(line.strip()); y+=52; line=''
            line+=' '+w
        if y<H-150: d.text((m,y),line.strip(),font=f,fill=ink); gt.append(line.strip()); y+=80
    return np.array(im),' '.join(gt)
def bg(kind,w,h,r):
    if kind=='wood':
        yy,xx=np.mgrid[0:h,0:w]; n=cv2.resize(r.randn(h//40+2,w//300+2).astype('f4'),(w,h),interpolation=3)
        v=np.sin(yy/9+n*4)*10+n*10+cv2.GaussianBlur(r.randn(h,w).astype('f4'),(0,0),1.5)*8
        return np.stack([125+v,84+v*.8,52+v*.6],-1)
    if kind=='dark': return np.full((h,w,3),(48,50,56),'f4')+cv2.GaussianBlur(r.randn(h,w).astype('f4'),(0,0),1)[...,None]*8
    if kind=='pale':
        n=cv2.resize(r.randn(8,8).astype('f4'),(w,h),interpolation=3); return np.stack([205+n*8,203+n*8,198+n*8],-1)
    if kind=='tiles':
        yy,xx=np.mgrid[0:h,0:w]; g=((xx//170+yy//170)%2); a=np.where(g[...,None]>0,(150,160,150),(95,110,120)).astype('f4'); return a+r.randn(h,w,1)*4
def scene(i,kind,bk,curl,tilt,rot,shadow,W=2400,H=3200):
    rng=random.Random(i); r=np.random.RandomState(i); tex,gt=page(kind,rng); th,tw=tex.shape[:2]
    asp=th/tw; nu,nv=60,70; u,v=np.meshgrid(np.linspace(0,1,nu),np.linspace(0,1,nv))
    # developable cylinder: arc length preserved along u
    z1=lambda s: curl*np.where(s<.35,(1-s/.35)**2*0.35,0)+curl*.12*np.sin(np.pi*s)
    s=np.linspace(0,1,400); z=z1(s); dz=np.gradient(z,s); dx=np.sqrt(np.clip(1-dz**2,.05,1)); x=np.concatenate([[0],np.cumsum((dx[1:]+dx[:-1])/2*np.diff(s))])
    X=np.interp(u,s,x)-x[-1]/2; Z=np.interp(u,s,z); Y=(v-.5)*asp
    P=np.stack([X,Y,-Z],-1)
    a,b,c=np.radians(tilt[0]),np.radians(tilt[1]),np.radians(rot)
    Rx=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]]);Ry=np.array([[np.cos(b),0,np.sin(b)],[0,1,0],[-np.sin(b),0,np.cos(b)]]);Rz=np.array([[np.cos(c),-np.sin(c),0],[np.sin(c),np.cos(c),0],[0,0,1]])
    P=P@(Rx@Ry@Rz).T; dist=1.42*max(1,asp/1.5); f=2500; q=P[...,2]+dist
    px=f*P[...,0]/q+W/2; py=f*P[...,1]/q+H/2
    pts=np.stack([px.ravel(),py.ravel()],1); k=2
    gx,gy=np.meshgrid(np.arange(0,W,k),np.arange(0,H,k))
    I=LinearNDInterpolator(pts,np.stack([u.ravel(),v.ravel(),np.interp(u,s,dz).ravel()],1)); m=I(gx,gy)
    # restrict to true outline
    ring=np.concatenate([np.stack([px[0],py[0]],1),np.stack([px[:,-1],py[:,-1]],1),np.stack([px[-1,::-1],py[-1,::-1]],1),np.stack([px[::-1,0],py[::-1,0]],1)])
    mask=np.zeros((H,W),'uint8'); cv2.fillPoly(mask,[np.round(ring).astype('i4')],255,lineType=cv2.LINE_AA)
    m=cv2.resize(np.nan_to_num(m).astype('f4'),(W,H),interpolation=1)
    pg=cv2.remap(tex,m[...,0]*(tw-1),m[...,1]*(th-1),cv2.INTER_AREA if 0 else cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype('f4')
    pg*=np.clip(1-0.45*m[...,2:3],.45,1.15)
    b=bg(bk,W,H,r); sh=cv2.GaussianBlur(np.roll(mask,(18,14),(0,1)),(0,0),16)[...,None]/255.; b=b*(1-.55*sh)
    al=mask[...,None]/255.; im=b*(1-al)+pg*al
    yy,xx=np.mgrid[0:H,0:W]; L=1.0-.28*(xx/W)-.18*(yy/H)
    if shadow:
        sm=np.zeros((H,W),'uint8'); cv2.ellipse(sm,(int(W*.72),int(H*.8)),(int(W*.42),int(H*.3)),-35,0,360,255,-1)
        for j in range(3): cv2.line(sm,(int(W*(.55+.1*j)),int(H*.55)),(int(W*(.35+.1*j)),int(H*.36)),255,130)
        L=L*(1-shadow*cv2.GaussianBlur(sm,(0,0),22)/255.)
    im=im*L[...,None]*np.array([1.0,.965,.9]); im=cv2.GaussianBlur(im.astype('f4'),(0,0),.8)+r.randn(H,W,3)*3.5
    n=f'{i:02d}-{kind}-{bk}'; Image.fromarray(np.clip(im,0,255).astype('uint8')).save(f'{out}/{n}.jpg',quality=88)
    c=[[px[0,0],py[0,0]],[px[0,-1],py[0,-1]],[px[-1,-1],py[-1,-1]],[px[-1,0],py[-1,0]]]
    return dict(name=n,corners=np.round(c,1).tolist(),aspect=round(asp,3),text=gt,curl=curl)

import itertools
q=random.Random(77); R=[]
kinds=['white','cream','receipt','colour','yellow','white','white','cream']; bgs=['wood','dark','pale','tiles']
for k in range(24):
    curl=q.choice([0,0,q.uniform(.25,.75),q.uniform(.25,.75)]); sg=q.choice([-1,1])
    R.append((q.choice(kinds),bgs[k%4],curl,(q.uniform(6,26)*(1 if curl else q.choice([-1,1])),q.uniform(-15,15)),q.uniform(-16,16),q.choice([0,q.uniform(.25,.5)])))
json.dump([scene(100+i,*a) for i,a in enumerate(R)],open(out+'/truth.json','w'))
