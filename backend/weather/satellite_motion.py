"""Experimental IR texture motion; never a cloud mask or forecast correction."""
import io, zipfile, xml.etree.ElementTree as ET, datetime as dt, math
import re
import numpy as np
import cv2

def cwa_root_time(z, name, href):
    """Only trust the CWA B13 title for the exact full-domain tile it links."""
    if name != "0/0/0.kml" or href != "0.png" or "doc.kml" not in z.namelist():
        return None
    if any(z.namelist().count(path) != 1 for path in ("doc.kml", name, "0/0/0.png")):
        raise ValueError("ambiguous KMZ entry")
    root = ET.fromstring(z.read("doc.kml"))
    docs = root.findall("{*}Document")
    if len(docs) != 1:
        return None
    links = docs[0].findall("{*}NetworkLink/{*}Link/{*}href")
    titles = docs[0].findall("{*}name")
    if len(links) != 1 or links[0].text != name or len(titles) != 1:
        return None
    title = (titles[0].text or "").strip()
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.B13\.ASA", title):
        return None
    # CWA uses Taiwan local time. The collector independently brackets the
    # download with two ObsTime reads and requires both to equal this instant.
    local = dt.datetime.strptime(title, "%Y-%m-%d_%H%M.B13.ASA")
    return local.replace(tzinfo=dt.timezone(dt.timedelta(hours=8)))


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
                # Only accept timestamps attached to this overlay or its ancestor.
                # A sibling overlay may describe a different observation.
                parents={child:parent for parent in root.iter() for child in parent}
                root_time=cwa_root_time(z,name,href)
                stamps=[]
                node=g
                while node is not None:
                    stamp=node.findtext("{*}TimeStamp/{*}when")
                    if stamp:
                        stamps.append(stamp)
                    span=node.find("{*}TimeSpan")
                    if span is not None:
                        begin=span.findtext("{*}begin")
                        end=span.findtext("{*}end")
                        if (not begin or begin!=end) and root_time is not None:
                            raise ValueError("ambiguous overlay time span")
                        if begin and begin==end:
                            stamps.append(begin)
                    node=parents.get(node)
                times=[root_time] if root_time is not None else []
                for stamp in stamps:
                    try:
                        value=dt.datetime.fromisoformat(stamp.replace("Z","+00:00"))
                        if value.tzinfo is not None: times.append(value)
                        elif root_time is not None: raise ValueError("missing timezone")
                    except ValueError:
                        if root_time is not None: raise ValueError("invalid overlay observation timestamp")
                        continue
                if len(set(times))>1: raise ValueError("conflicting overlay observation timestamps")
                t=times[0] if times else None
                # Common 0.02-degree pixel-center grid, north to south.
                lon,lat=np.meshgrid(np.arange(114.01,127,.02),np.arange(28.99,20,-.02))
                h,width=img.shape
                out=cv2.remap(img,((lon-w)/(e-w)*width-.5).astype("float32"),((n-lat)/(n-s)*h-.5).astype("float32"),cv2.INTER_LINEAR)
                return out,t
    raise ValueError("No supported full-region GroundOverlay")

def tensor_strength(im):
    gx=cv2.Sobel(im,cv2.CV_32F,1,0,ksize=3,scale=0.125)
    gy=cv2.Sobel(im,cv2.CV_32F,0,1,ksize=3,scale=0.125)
    xx=cv2.GaussianBlur(gx*gx,(15,15),3)
    yy=cv2.GaussianBlur(gy*gy,(15,15),3)
    xy=cv2.GaussianBlur(gx*gy,(15,15),3)
    return np.maximum(0,0.5*(xx+yy-np.sqrt((xx-yy)**2+4*xy**2)))

def motion(a,b,seconds,diagnostics=None,enhance=False,method="laplacian",*,grid_step=25):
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
    if method not in ("laplacian","tensor"): raise ValueError("texture method")
    residual=np.abs(a.astype(np.float32)-cv2.remap(b.astype(np.float32),x+f[:,:,0],y+f[:,:,1],cv2.INTER_LINEAR))
    residual_ok=cv2.blur(residual,(9,9))<=12
    if method=="tensor":
        strength=tensor_strength(a)
        target=cv2.remap(tensor_strength(b),x+f[:,:,0],y+f[:,:,1],cv2.INTER_LINEAR)
        tex=(strength>=0.25)&(target>=0.25)
        d["tensor_percentiles"]=np.percentile(strength,[10,25,50,75,90,95,99]).tolist()
    d.update(method=method,residual_pass=int(residual_ok.sum()),residual_median=float(np.median(residual)))
    valid=fb&tex&bounds
    if method=="tensor": valid &= residual_ok
    d.update(pixel_count=int(a.size),fb_pass=int(fb.sum()),texture_pass=int(tex.sum()),bounds_pass=int(bounds.sum()),combined_pass=int(valid.sum()),windows=0,rejected_quality=0,rejected_speed=0,rejected_stationary=0)

    d['rejected_coherence']=0
    vectors=[]
    if grid_step not in (5,25): raise ValueError("grid step")
    for yy in range(20,a.shape[0]-20,grid_step):
        for xx in range(20,a.shape[1]-20,grid_step):
            sl=np.s_[yy-8:yy+9,xx-8:xx+9]; mask=valid[sl]
            d['windows']+=1
            if mask.mean()<.6:
                d['rejected_quality']+=1
                continue
            dx,dy=np.median(f[sl][mask],axis=0)
            if method=="tensor":
                local=f[sl][mask]
                coherent=np.linalg.norm(local-np.array([dx,dy]),axis=1)<=max(0.75,0.35*math.hypot(dx,dy))
                if coherent.mean()<.8:
                    d['rejected_coherence']+=1
                    continue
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
