"""Historical H09 B13 experiment. No operational model inputs or releases."""
import bz2, json, os, sys, hashlib, math, tempfile, datetime as dt
from collections import Counter
from email.utils import parsedate_to_datetime
from pathlib import Path
from functools import lru_cache
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError
import numpy as np

UTC=dt.timezone.utc
minute=60000
root=Path(os.environ.get('RUNNER_TEMP','/tmp'))/'sat-replay'
calls=0
class Skip(Exception): pass
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):return None
def check(ok,reason):
    if not ok:raise Skip(reason)
def dates(ms):return dt.datetime.fromtimestamp(ms/1000,UTC)
def slots(obs):
    cutoff=obs-60*minute
    end=cutoff//(10*minute)*10*minute-30*minute
    return end-10*minute,end,cutoff

def unpack_hsd(raw):
    # NOAA parallel bzip2 concatenates several complete streams in one HSD file.
    remaining=raw
    data=bytearray()
    while remaining:
        check(remaining.startswith(b'BZh') and len(data)<9000000,'compression')
        dec=bz2.BZ2Decompressor()
        data.extend(dec.decompress(remaining,max_length=9000000-len(data)))
        check(dec.eof,'truncated')
        remaining=dec.unused_data
    check(len(data)>=282 and len(data)==sum(int.from_bytes(data[i:i+4],'little') for i in (70,74)),'length')
    return bytes(data)

def segment(t,seq,folder):
    global calls
    from satpy.readers.ahi_hsd import _BASIC_INFO_TYPE
    d=dates(t)
    file=f'HS_H09_{d:%Y%m%d_%H%M}_B13_FLDK_R20_S{seq:02d}10.DAT'
    url=f'https://noaa-himawari9.s3.amazonaws.com/AHI-L1b-FLDK/{d:%Y/%m/%d/%H%M}/{file}.bz2'
    check(calls<32,'budget')
    calls+=1
    try:
        with build_opener(NoRedirect).open(Request(url),timeout=12) as resp:
            size=int(resp.headers['Content-Length'])
            check(0<size<=5000000,'size')
            raw=resp.read(size)
            check(len(raw)==size,'size')
            published=round(parsedate_to_datetime(resp.headers['Last-Modified']).timestamp()*1000)
    except HTTPError as e:raise Skip('http'+str(e.code))
    except (OSError,TypeError,ValueError):raise Skip('network')
    data=unpack_hsd(raw)
    h=np.frombuffer(data,dtype=_BASIC_INFO_TYPE,count=1)[0]
    start,end,created=[round((float(h[k])-40587)*86400000) for k in
        ('observation_start_time','observation_end_time','file_creation_time')]
    check(h['file_name'].decode().strip().removesuffix('.bz2')==file and
          h['observation_area']==b'FLDK' and int(h['observation_timeline'])==int(d.strftime('%H%M')),'header')
    check(t-60000<=start<end<=t+11*minute and end<=created+2000 and published>=end,'time')
    offset=0
    for block in range(1,7):
        check(data[offset]==block,'header')
        offset+=int.from_bytes(data[offset+1:offset+3],'little')
    check(data[offset]==7 and data[offset+3]==10 and data[offset+4]==seq and
          int.from_bytes(data[offset+5:offset+7],'little')==1+550*(seq-1),'header')
    p=folder/file
    p.write_bytes(data)
    return str(p),dict(name=file,start=start,end=end,created=created,published=published,sha256=hashlib.sha256(raw).hexdigest())

@lru_cache(maxsize=32)
def frame(t):
    from satpy import Scene
    try:
        with tempfile.TemporaryDirectory() as folder:
            files,heads=zip(*(segment(t,i,Path(folder)) for i in (3,4)))
            # S03 and S04 scan different lines sequentially within one nominal slot.
            check(heads[0]['start']<heads[0]['end']<=heads[1]['end'] and
                  abs(heads[0]['end']-heads[1]['start'])<=2,'scan-gap')
            sc=Scene(reader='ahi_hsd',filenames=list(files))
            sc.load(['B13'],calibration='brightness_temperature')
            band=sc['B13']
            check(band.attrs['units']=='K','decode')
            grid=band.attrs['area']
            y,x=np.mgrid[0:450,0:650]
            ix,iy=grid.get_array_indices_from_lonlat(114.01+x*.02,28.99-y*.02)
            values=band.values[iy.filled(0),ix.filled(0)]
            valid=~(np.ma.getmaskarray(ix)|np.ma.getmaskarray(iy))&(values>=150)&(values<=350)
            check(valid.mean()>.80,'coverage')
            return np.where(valid,values,np.nan),heads,None
    except Skip as e:return None,None,str(e)
    except Exception as e:
        print('HSD reader error',type(e).__name__,str(e)[:200])
        return None,None,'decode-'+type(e).__name__

@lru_cache(maxsize=32)
def pair(t1,t2):
    from satellite_motion import motion
    a,ha,err=frame(t1)
    if err:return None,err
    b,hb,err=frame(t2)
    if err:return None,err
    if np.array_equal(a,b,equal_nan=True):return None,'identical'
    img=lambda x:np.clip((310-np.nan_to_num(x,nan=310))*2,0,255).astype('uint8')
    vectors=motion(img(a),img(b),(t2-t1)/1000,method='tensor',enhance=True,grid_step=5)
    return (b,ha+hb,vectors),None

def distance(o,v):
    return 111*math.hypot(o['lat']-v['lat'],(o['lon']-v['lon'])*math.cos(math.radians(o['lat'])))
def features(o):
    t1,t2,cut=slots(o['observedAt'])
    reason='motion'
    # Fixed preference, independent of grade. Only use imagery published before cutoff.
    for interval,offset in [(10,0),(10,10),(10,20),(10,-10),
                            (20,0),(20,10),(20,-10),(30,0),(30,-10)]:
        shift=offset*minute
        if cut-(t2-shift)>=60*minute:raise Skip(reason)
        p,err=pair(t2-shift-interval*minute,t2-shift)
        if err:
            if shift==0 and interval==10:reason=err
            continue
        b,heads,vectors=p
        available=max(max(h['published'],h['created']) for h in heads)
        if available>cut:
            if shift==0 and interval==10:reason='late'
            continue
        nearby=[v for v in vectors if distance(o,v)<50 and .6<=v['quality']<=1 and 1<=v['speed_kmh']<=200]
        original=[v for v in nearby if (round((28.99-v['lat'])/.02)-20)%25==0 and
                  (round((v['lon']-114.01)/.02)-20)%25==0]
        if nearby:
            nearby=original or nearby
            break
        reason='motion'
    else:raise Skip(reason)
    def patch(lat,lon):
        x,y=round((lon-114.01)/.02),round((28.99-lat)/.02)
        check(5<=x<645 and 5<=y<445,'coverage')
        k=b[y-5:y+6,x-5:x+6]
        check(np.isfinite(k).mean()>=.9,'coverage')
        return float(np.nanmedian(k))
    local=patch(o['lat'],o['lon'])
    # Solar azimuth at target time, independent of observed weather.
    day=dates(o['observedAt']+480*minute)
    angle=2*math.pi*(day.timetuple().tm_yday-81)/365
    eq=9.87*math.sin(2*angle)-7.53*math.cos(angle)-1.5*math.sin(angle)
    decl=math.radians(23.44*math.sin(angle))
    ha=math.radians((day.hour*60+day.minute+eq+4*(o['lon']-120)-720)/4)
    lat,lon=map(math.radians,(o['lat'],o['lon']))
    z=math.pi+math.atan2(math.sin(ha),math.cos(ha)*math.sin(lat)-math.tan(decl)*math.cos(lat))
    corridor=[]
    for km in (25,50,100,150,200,300):
        d=km/6371
        y=math.asin(math.sin(lat)*math.cos(d)+math.cos(lat)*math.sin(d)*math.cos(z))
        x=lon+math.atan2(math.sin(z)*math.sin(d)*math.cos(lat),math.cos(d)-math.sin(lat)*math.sin(y))
        corridor.append(patch(math.degrees(y),math.degrees(x)))
    speeds=[v['speed_kmh']*math.cos(math.radians(v['direction_deg'])-z) for v in nearby]
    return dict(key=o['key'],grade=o['grade'],date=str(day.date()),period=o['period'],
        availableAt=available,segments=heads,intervalMinutes=interval,leadAtCutoffMinutes=(cut-t2+shift)/minute,gridStep=25 if original else 5,vectorCount=len(nearby),
        features=[local,*corridor,float(np.median(speeds)),int(o['period']=='sunset')])

def train(samples,report):
    days=sorted({s['date'] for s in samples})
    report.update(days=len(days),trained=False)
    if len(samples)<30 or len(days)<3:
        report['reason']='insufficient-days-or-samples'
        return None
    split=days[max(2,int(.8*len(days)))]
    a=[s for s in samples if s['date']<split]
    b=[s for s in samples if s['date']>=split]
    report.update(train=len(a),test=len(b))
    if len(a)<6 or len(b)<4 or any({s['grade']>0 for s in group}!={True,False} for group in (a,b)):
        report['reason']='insufficient-independent-labels'
        return None
    from lightgbm import LGBMRegressor
    X=lambda rows:np.asarray([s['features'] for s in rows])
    Y=lambda rows:np.asarray([s['grade'] for s in rows])
    freq=Counter((s['date'],s['period']) for s in a)
    weights=[1/freq[s['date'],s['period']] for s in a]
    model=LGBMRegressor(n_estimators=30,num_leaves=4,min_child_samples=4,n_jobs=1,random_state=42,verbosity=-1)
    model.fit(X(a),Y(a),sample_weight=weights)
    pred=model.booster_.predict(X(b))
    report['comparison']=[dict(actual=int(g),predicted=round(float(np.mean(pred[Y(b)==g])),2)) for g in np.unique(Y(b))]
    report.update(trained=True,mae=float(np.mean(abs(pred-Y(b)))),
        baselineMae=float(np.mean(abs(np.median(Y(a))-Y(b)))))
    return model.booster_.model_to_string()

def main():
    data=json.loads((root/'input.json').read_text())
    samples=[]; failures={}; reused=0
    for o in data['rows']:
        try:
            old=data['previous'].get(o['key'])
            if old:
                check(old['availableAt']<=o['observedAt']-60*minute and old['grade']==o['grade'],'time')
                reused+=1
            samples.append(old or features(o))
        except Skip as e:failures[o['key']]=str(e)
    report=dict(total=len(data['rows']),usable=len(samples),reused=reused,requests=calls,
        failed=dict(Counter(failures.values())),formalTrainingEligible=False,operationalPromotion=False)
    model=train(samples,report)
    print('SATELLITE_REPLAY',json.dumps(report))
    result=dict(policy='H09-B13-v1',signature=data['signature'],report=report,
        samples=samples,failures=failures,model=model)
    (root/'output.json').write_text(json.dumps(result,allow_nan=False))

if __name__=='__main__':
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'weather'))
    main()
