"""Taiwan solar windows, offline NOAA approximation; all times Asia/Taipei."""
import datetime as d, math, json
from pathlib import Path
TZ=d.timezone(d.timedelta(hours=8))
SITES={"Taipei":(25.04,121.56),"Taichung":(24.15,120.67),"Tainan":(23,120.2),"Hengchun":(22,120.74),"Hualien":(23.98,121.61),"Taitung":(22.75,121.15),"Penghu":(23.57,119.57),"Kinmen":(24.43,118.32),"Matsu":(26.16,119.95)}
def terms(day):
    g=2*math.pi/(366 if __import__('calendar').isleap(day.year) else 365)*(day.timetuple().tm_yday-1)
    eq=229.18*(.000075+.001868*math.cos(g)-.032077*math.sin(g)-.014615*math.cos(2*g)-.040849*math.sin(2*g))
    dec=.006918-.399912*math.cos(g)+.070257*math.sin(g)-.006758*math.cos(2*g)+.000907*math.sin(2*g)-.002697*math.cos(3*g)+.00148*math.sin(3*g)
    return eq,dec

def position(now,lat,lon):
    local=now.astimezone(TZ);eq,dec=terms(local.date())
    h=math.radians((local.hour*60+local.minute+local.second/60+eq+4*lon-480)/4-180)
    p=math.radians(lat)
    alt=math.asin(max(-1,min(1,math.sin(p)*math.sin(dec)+math.cos(p)*math.cos(dec)*math.cos(h))))
    az=(math.degrees(math.atan2(math.sin(h),math.cos(h)*math.sin(p)-math.tan(dec)*math.cos(p)))+180)%360
    return dict(altitude_deg=math.degrees(alt),azimuth_deg=az)

def solar(day,lat,lon):
    eq,dec=terms(day)
    noon=1200-4*lon-eq
    p=math.radians(lat)
    def angle(h):return math.degrees(math.acos((math.sin(math.radians(h))-math.sin(p)*math.sin(dec))/(math.cos(p)*math.cos(dec))))*4
    def time(m):return (d.datetime.combine(day,d.time(),TZ)+d.timedelta(minutes=m)).isoformat()
    return dict(lat=lat,lon=lon,nautical_dawn=time(noon-angle(-12)),nautical_dusk=time(noon+angle(-12)),astronomical_dawn=time(noon-angle(-18)),astronomical_dusk=time(noon+angle(-18)),golden_morning_start=time(noon-angle(-4)),golden_morning_end=time(noon-angle(6)),golden_evening_start=time(noon+angle(6)),golden_evening_end=time(noon+angle(-4)),sunrise=time(noon-angle(-.833)),sunset=time(noon+angle(-.833)),civil_dawn=time(noon-angle(-6)),civil_dusk=time(noon+angle(-6)),solar_noon=time(noon),noon_altitude_deg=90-abs(lat-math.degrees(dec)))
def plan(day,delay=0):
    sites={k:solar(day,*v) for k,v in SITES.items()}
    windows=[]
    for event in ('sunrise','sunset'):
        times=[d.datetime.fromisoformat(x[event]) for x in sites.values()]
        start=min(times)-d.timedelta(minutes=150+delay);end=max(times)+d.timedelta(minutes=30)
        windows.append(dict(event=event,start=start.isoformat(),end=end.isoformat()))
    return dict(date=day.isoformat(),sites=sites,windows=windows)
def latency():
    p=Path('frontend/satellite/motion/acquisition.json')
    if not p.exists():return 0
    try:return max(0,min(45,round(float(json.loads(p.read_text())['median_first_seen_seconds'])/60)))
    except (ValueError,TypeError,KeyError,OSError):return 0

def eligible(now):
    return any(d.datetime.fromisoformat(w['start'])<=now<=d.datetime.fromisoformat(w['end']) for w in plan(now.astimezone(TZ).date(),latency())['windows'])
def publish(now):
    p=Path('frontend/satellite/motion/solar-plan.json')
    day=now.astimezone(TZ).date()
    p.write_text(json.dumps(dict(version='V4.9.3.13',delay_buffer_minutes=latency(),today=plan(day,latency()),tomorrow=plan(day+d.timedelta(days=1),latency()),scheduled_runs_per_day=20,account_usage=None)))
