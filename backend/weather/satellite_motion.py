"""Experimental IR texture motion; never a cloud mask or forecast correction."""
import io, zipfile, xml.etree.ElementTree as ET, datetime as dt, math
import numpy as np
import cv2

def decode(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sum(i.file_size for i in z.infolist())>100_000_000: raise ValueError("expanded size")
        for name in z.namelist():
            if not name.lower().endswith(".kml"): continue
            root=ET.fromstring(z.read(name))
            for g in root.findall(".//{*}GroundOverlay"):
                b=g.find("{*}LatLonBox")
                if b is None: continue
                n,s,e,w=[float(b.findtext("{*}"+k)) for k in ("north","south","east","west")]
                if not (-90<=s<n<=90 and -180<=w<e<=180) or float(b.findtext("{*}rotation","0")): continue
                if not (s<=20 and n>=29 and w<=114 and e>=127): continue
                href=g.findtext("{*}Icon/{*}href")
                import posixpath
                img=cv2.imdecode(np.frombuffer(z.read(posixpath.join(posixpath.dirname(name),href)),np.uint8),cv2.IMREAD_GRAYSCALE)
                if img is None: continue
                stamp=g.findtext("{*}TimeStamp/{*}when") or root.findtext(".//{*}TimeStamp/{*}when")
                t=dt.datetime.fromisoformat(stamp.replace("Z","+00:00")) if stamp else None
                if t and t.tzinfo is None: t=None
                # Common 0.02-degree pixel-center grid, north to south.
                lon,lat=np.meshgrid(np.arange(114.01,127,.02),np.arange(28.99,20,-.02))
                h,width=img.shape
                out=cv2.remap(img,((lon-w)/(e-w)*width-.5).astype("float32"),((n-lat)/(n-s)*h-.5).astype("float32"),cv2.INTER_LINEAR)
                return out,t
    raise ValueError("No supported full-region GroundOverlay")

def motion(a,b,seconds,diagnostics=None,enhance=False):
    if a.shape!=b.shape or not 300<=seconds<=4500: raise ValueError("frame interval")
    d=diagnostics if diagnostics is not None else {}
    d.update(shape=list(a.shape),interval_seconds=seconds,mean_abs_difference=float(np.mean(cv2.absdiff(a,b))),contrast=[float(a.std()),float(b.std())],percentiles=[np.percentile(im,[1,5,50,95,99]).tolist() for im in (a,b)],enhanced=enhance)
    if enhance:
        lo,hi=np.percentile(np.concatenate((a.ravel(),b.ravel())),[1,99])
        if hi-lo>=8:
            a=np.clip((a.astype(np.float32)-lo)*255/(hi-lo),0,255).astype(np.uint8)
            b=np.clip((b.astype(np.float32)-lo)*255/(hi-lo),0,255).astype(np.uint8)
    f=cv2.calcOpticalFlowFarneback(a,b,None,.5,4,21,3,7,1.5,0)
    rev=cv2.calcOpticalFlowFarneback(b,a,None,.5,4,21,3,7,1.5,0)
    y,x=np.indices(a.shape,dtype=np.float32)
    back=cv2.remap(rev,x+f[:,:,0],y+f[:,:,1],cv2.INTER_LINEAR)
    texture=cv2.Laplacian(a,cv2.CV_32F)
    fb=np.linalg.norm(f+back,axis=2)<1
    tex=cv2.blur(texture**2,(15,15))>25
    bounds=(x+f[:,:,0]>=0)&(x+f[:,:,0]<a.shape[1]-1)&(y+f[:,:,1]>=0)&(y+f[:,:,1]<a.shape[0]-1)
    valid=fb&tex&bounds
    d.update(pixel_count=int(a.size),fb_pass=int(fb.sum()),texture_pass=int(tex.sum()),bounds_pass=int(bounds.sum()),combined_pass=int(valid.sum()),windows=0,rejected_quality=0,rejected_speed=0,rejected_stationary=0)

    vectors=[]
    for yy in range(20,a.shape[0]-20,25):
        for xx in range(20,a.shape[1]-20,25):
            sl=np.s_[yy-8:yy+9,xx-8:xx+9]; mask=valid[sl]
            d['windows']+=1
            if mask.mean()<.6:
                d['rejected_quality']+=1
                continue
            dx,dy=np.median(f[sl][mask],axis=0)
            lat=28.99-yy*.02;lon=114.01+xx*.02
            east=float(dx)*.02*111.2*math.cos(math.radians(lat))*3600/seconds
            north=-float(dy)*.02*111.2*3600/seconds
            speed=math.hypot(east,north)
            if speed>200:
                d['rejected_speed']+=1
                continue
            if speed<1:
                d['rejected_stationary']+=1
                continue
            vectors.append(dict(lat=lat,lon=lon,speed_kmh=speed,direction_deg=math.degrees(math.atan2(east,north))%360 if speed>=1 else None,quality=float(mask.mean())))
    d['accepted']=len(vectors)
    return vectors
