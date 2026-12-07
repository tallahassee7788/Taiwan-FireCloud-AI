// V1.4 experimental non-commercial weather forecast preview.
const statusEl=document.getElementById('status'), period=document.getElementById('period'), date=document.getElementById('validAt'), button=document.getElementById('load');
document.querySelector('.tag').textContent='V2.9 · EXPERIMENTAL';
document.querySelector('.hero p:not(.eyebrow)').textContent='真實數值天氣預報｜晨昏火燒雲預測指數';
date.parentElement.hidden=false;
date.parentElement.firstChild.textContent='有效時間（台灣 UTC+8，24小時制）';
date.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date()).replace(' ','T');date.min=date.value;
const taiwanHour=Number(date.value.slice(11,13));period.value=taiwanHour>=9&&taiwanHour<20?'sunset':'sunrise';
const maxDate=new Date(Date.now()+86400000);date.max=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(maxDate).replace(' ','T');
button.textContent='取得氣象預報';
const note=document.querySelector('.footnote');
note.innerHTML='<b>資料與限制</b><p>火燒雲預測指數與日出／日落完整度均為未經歷史實況校準的經驗指標，並非發生或可見機率。攝影建議僅供行程參考。氣象來源：<a style="color:#ffb487" href="https://open-meteo.com/">Open-Meteo</a> 自動選模，非商業測試。約 20–30 km 本地取樣，約 3 km 顯示像素插值，非原生 3 km 氣象網格。遠方 50/100/150/300 km 太陽方向低中雲代理遮蔽，非實際光線追蹤；未納入地形、雲底高度或 CWA 修正。透明可能為零值或無資料，近海亦可能著色。</p>';
const legend=document.createElement('div');legend.style.cssText='margin-top:12px;font-size:12px';legend.innerHTML='<div style="height:12px;border-radius:6px;background:linear-gradient(90deg,rgba(220,0,0,0),rgba(220,0,0,1))"></div><div style="display:flex;justify-content:space-between"><span>0 低</span><span>50</span><span>100 高</span></div>';statusEl.after(legend);
const panel=document.createElement('details');panel.innerHTML='<summary>熱力圖色階與分析設定</summary><div style="display:flex;flex-wrap:wrap;gap:12px;padding:10px"><label>顏色 <input id="heatColor" type="color" value="#dc0000"></label><label>透明度 <input id="heatOpacity" type="range" min="10" max="100" value="100"></label><label>平滑距離 <input id="heatSmooth" type="range" min="15" max="45" value="25"></label><label>遠方遮蔽權重 <input id="shadeWeight" type="range" min="0" max="100" value="60"></label></div>';legend.after(panel);
const color=document.getElementById('heatColor'),opacity=document.getElementById('heatOpacity'),smooth=document.getElementById('heatSmooth'),shade=document.getElementById('shadeWeight');
const clock=document.createElement('span');date.after(clock);
date.hidden=true;date.style.display='none';
const picker=document.createElement('span');picker.style.cssText='display:flex;flex-wrap:nowrap;gap:5px;align-items:center;min-width:0';
const daySelect=document.createElement('input');daySelect.type='date';daySelect.setAttribute('aria-label','日期');daySelect.min=date.min.slice(0,10);daySelect.max=date.max.slice(0,10);daySelect.value=date.value.slice(0,10);
const hourSelect=document.createElement('select'),minuteSelect=document.createElement('select');hourSelect.setAttribute('aria-label','小時（24小時制）');minuteSelect.setAttribute('aria-label','分鐘');
for(const [el,n] of [[hourSelect,24],[minuteSelect,60]])for(let i=0;i<n;i++){const v=String(i).padStart(2,'0');el.add(new Option(v,v));}
hourSelect.value=date.value.slice(11,13);minuteSelect.value=date.value.slice(14,16);
daySelect.style.cssText='width:145px;min-width:0;flex:1';hourSelect.style.cssText=minuteSelect.style.cssText='width:62px;flex:0 0 62px;padding:5px';clock.hidden=true;clock.style.display='none';picker.append(daySelect,hourSelect,document.createTextNode(':'),minuteSelect);date.after(picker);
function syncTime(){let v=daySelect.value+'T'+hourSelect.value+':'+minuteSelect.value;if(!daySelect.value||v<date.min)v=date.min;if(v>date.max)v=date.max;date.value=v;daySelect.value=v.slice(0,10);hourSelect.value=v.slice(11,13);minuteSelect.value=v.slice(14,16);showClock();date.dispatchEvent(new Event('change'));}
for(const el of [daySelect,hourSelect,minuteSelect])el.addEventListener('change',syncTime);
function showClock(){clock.textContent=date.value.replace('T',' ')+' UTC+8';}showClock();date.addEventListener('input',showClock);
const uiStyle=document.createElement('style');uiStyle.textContent='.controls{grid-template-columns:minmax(90px,120px) minmax(275px,1fr) auto;align-items:end;gap:8px}.controls select,.controls input,.controls button{min-height:36px;font-size:13px}.controls button{white-space:nowrap;padding:6px 12px}.forecast-tools{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-top:10px}.forecast-tools details{flex:1 1 220px}.gps-search{flex:1 1 300px;display:flex;gap:6px;align-items:center}.gps-search input{min-width:0;min-height:36px;font-size:13px}.gps-search button{width:auto;white-space:nowrap;min-height:36px;font-size:13px;padding:6px 12px}@media(max-width:640px){.controls{grid-template-columns:1fr auto}.controls label:nth-child(2){grid-column:1/-1;grid-row:2}.controls button{grid-column:2;grid-row:1}.gps-search{flex-basis:100%}}';document.head.append(uiStyle);
const toolsRow=document.createElement('div');toolsRow.className='forecast-tools';panel.before(toolsRow);toolsRow.append(panel);
const gps=document.createElement('form');gps.className='gps-search';gps.innerHTML='<input aria-label="GPS 緯度、經度" placeholder="GPS：24.1477, 120.6736" required><button type="submit">定位分析</button>';toolsRow.append(gps);
const gpsInput=gps.querySelector('input');const gpsStatus=document.createElement('div');gpsStatus.setAttribute('role','status');gpsStatus.style.cssText='font-size:12px;color:#ffd2ae';toolsRow.after(gpsStatus);
const settings=[color,opacity,smooth,shade];
try{const saved=JSON.parse(localStorage.getItem('firecloud-settings')||'{}');for(const el of settings){if(saved[el.id]!=null)el.value=saved[el.id];}}catch{}
function saveSettings(){try{localStorage.setItem('firecloud-settings',JSON.stringify(Object.fromEntries(settings.map(el=>[el.id,el.value]))));}catch{}}
function updateLegend(){legend.firstElementChild.style.background='linear-gradient(90deg,transparent,'+color.value+')';}

updateLegend();
if(typeof L==='undefined'){statusEl.textContent='地圖元件載入失敗';button.disabled=true;gps.querySelector('button').disabled=true;}else{
const map=L.map('map').setView([23.7,120.8],7);
const satPane=map.createPane('satellite');satPane.style.zIndex=350;satPane.style.pointerEvents='none';
const satGroup=L.layerGroup().addTo(map);
const satControl=L.control({position:'topright'});
satControl.onAdd=()=>{const el=L.DomUtil.create('div');el.style.cssText='background:white;color:#222;padding:9px;border-radius:6px;max-width:220px;font-size:12px';el.innerHTML='<b>中央氣象署衛星疊圖</b><select aria-label="衛星圖層" style="color:#222;background:white;min-height:30px"><option value="">關閉</option><option value="O-B0030-002">東亞紅外線色調強化雲圖</option><option value="O-B0033-003">紅外線黑白（KMZ）</option><option value="O-B0033-004">可見光黑白（KMZ）</option></select><label>透明度 <input type="range" min="0" max="100" value="50"></label><div role="status">即時觀測，非未來預報</div>';L.DomEvent.disableClickPropagation(el);L.DomEvent.disableScrollPropagation(el);const sel=el.querySelector('select'),alpha=el.querySelector('input'),msg=el.querySelector('[role=status]');let seq=0;try{const s=JSON.parse(localStorage.getItem('sat-settings')||'{}');if([...sel.options].some(o=>o.value===s.id))sel.value=s.id;alpha.value=s.alpha??50;}catch{}function save(){try{localStorage.setItem('sat-settings',JSON.stringify({id:sel.value,alpha:alpha.value}));}catch{}}alpha.oninput=()=>{save();satGroup.eachLayer(l=>l.setOpacity(alpha.value/100));};async function refresh(){const token=++seq;satGroup.clearLayers();save();if(!sel.value){msg.textContent='衛星圖層已關閉';return;}msg.textContent='讀取官方 KMZ…';try{const id=sel.value;const base='https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/'+id;if(id==='O-B0030-002'){
const img=new Image();img.crossOrigin='anonymous';await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('尚未發布衛星快照，請確認 GitHub Actions 與 Cloudflare 部署'));img.src='./satellite/O-B0030-002.jpg?t='+Math.floor(Date.now()/600000);});
if(!img.naturalWidth||!img.naturalHeight)throw Error('影像尺寸無效');
const rad=Math.PI/180, n=Math.log(Math.cos(30*rad)/Math.cos(60*rad))/Math.log(Math.tan(Math.PI/4+60*rad/2)/Math.tan(Math.PI/4+30*rad/2)),F=Math.cos(30*rad)*Math.pow(Math.tan(Math.PI/4+30*rad/2),n)/n;
function lcc(lat,lon){const rho=F/Math.pow(Math.tan(Math.PI/4+lat*rad/2),n),theta=n*(lon-128.5)*rad;return [rho*Math.sin(theta),F-rho*Math.cos(theta)];}
const sw=lcc(-1.503,102.111),ne=lcc(48.589,155.270);
const src=document.createElement('canvas');src.width=img.naturalWidth;src.height=img.naturalHeight;const sc=src.getContext('2d');sc.drawImage(img,0,0);const pixels=sc.getImageData(0,0,src.width,src.height).data;
const crop=L.latLngBounds([20,114],[29,127]),cn=document.createElement('canvas');cn.width=650;cn.height=500;const ctx=cn.getContext('2d'),out=ctx.createImageData(cn.width,cn.height),a=map.options.crs.project(crop.getSouthWest()),b=map.options.crs.project(crop.getNorthEast());
for(let y=0;y<cn.height;y++)for(let x=0;x<cn.width;x++){const ll=map.options.crs.unproject(L.point(a.x+(b.x-a.x)*(x+.5)/cn.width,b.y-(b.y-a.y)*(y+.5)/cn.height));const anchor=map.options.crs.project(L.latLng(23.7,120.8)), pos=map.options.crs.project(ll), sample=map.options.crs.unproject(L.point(anchor.x+(pos.x-anchor.x)*1.35+18000,anchor.y+(pos.y-anchor.y)*1.25+5000)),q=lcc(sample.lat,sample.lng),u=Math.floor(src.width*(q[0]-sw[0])/(ne[0]-sw[0])),v=Math.floor(src.height*(ne[1]-q[1])/(ne[1]-sw[1]));if(u<0||u>=src.width||v<0||v>=src.height)continue;const i=(y*cn.width+x)*4,j=(v*src.width+u)*4;out.data.set(pixels.subarray(j,j+4),i);}
ctx.putImageData(out,0,0);if(token!==seq)return;L.imageOverlay(cn.toDataURL(),crop,{pane:'satellite',opacity:alpha.value/100,interactive:false}).addTo(satGroup);msg.textContent='CWA 色調強化｜近似投影，觀測時間未確認';try{const m=await fetch('./satellite/O-B0030-002.json',{cache:'no-store'});if(m.ok){const j=await m.json();if(token===seq&&j.downloaded_at)msg.textContent='CWA 色調強化｜暫定校正｜下載：'+new Date(j.downloaded_at).toLocaleString('sv-SE',{timeZone:'Asia/Taipei'})+'｜非觀測時間';}}catch{}return;}
const res=await fetch(base+'.kmz',{signal:AbortSignal.timeout(60000)});if(!res.ok)throw Error('HTTP '+res.status);const zip=await JSZip.loadAsync(await res.arrayBuffer());const layers=[];const target=L.latLngBounds([20,114],[29,127]);for(const name of Object.keys(zip.files).filter(n=>n.toLowerCase().endsWith('.kml'))){const xml=new DOMParser().parseFromString(await zip.file(name).async('string'),'application/xml');for(const g of xml.getElementsByTagNameNS('*','GroundOverlay')){const b=g.getElementsByTagNameNS('*','LatLonBox')[0];if(!b)continue;const get=k=>b.getElementsByTagNameNS('*',k)[0]?.textContent;const [n,s,e,w]=['north','south','east','west'].map(k=>Number(get(k)));if(![n,s,e,w].every(Number.isFinite)||n<=s||e<=w||Number(get('rotation')||0)!==0)continue;const bounds=L.latLngBounds([s,w],[n,e]);if(!target.intersects(bounds))continue;const href=g.getElementsByTagNameNS('*','Icon')[0]?.getElementsByTagNameNS('*','href')[0]?.textContent;if(!href)continue;const path=(name.includes('/')?name.slice(0,name.lastIndexOf('/')+1):'')+href;const f=zip.file(path)||zip.file(href);if(!f)continue;const bitmap=await createImageBitmap(await f.async('blob'));const crop=L.latLngBounds([Math.max(s,20),Math.max(w,114)],[Math.min(n,29),Math.min(e,127)]);const cn=document.createElement('canvas');cn.width=Math.max(1,Math.min(1024,Math.round(bitmap.width*(crop.getEast()-crop.getWest())/(e-w))));cn.height=Math.max(1,Math.min(1024,Math.round(bitmap.height*(crop.getNorth()-crop.getSouth())/(n-s))));const ctx=cn.getContext('2d');const top=map.options.crs.project(crop.getNorthWest()).y, bottom=map.options.crs.project(crop.getSouthWest()).y;for(let y=0;y<cn.height;y++){const lat=map.options.crs.unproject(L.point(0,top-(top-bottom)*(y+.5)/cn.height)).lat;ctx.drawImage(bitmap,(crop.getWest()-w)/(e-w)*bitmap.width,(n-lat)/(n-s)*bitmap.height,(crop.getEast()-crop.getWest())/(e-w)*bitmap.width,1,0,y,cn.width,1);}bitmap.close();layers.push(L.imageOverlay(cn.toDataURL(),crop,{pane:'satellite',opacity:alpha.value/100,interactive:false}));}}if(token!==seq)return;if(!layers.length)throw Error('未找到支援的地理定位影像');for(const l of layers)l.addTo(satGroup);msg.textContent='CWA 即時觀測影像｜觀測時間未確認';}catch(e){if(token===seq)msg.textContent='衛星載入失敗：'+e.message;}}sel.onchange=refresh;const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';script.onload=()=>{refresh();setInterval(()=>{if(sel.value)refresh();},600000);};script.onerror=()=>{msg.textContent='KMZ 解壓元件載入失敗';};document.head.append(script);return el;};satControl.addTo(map);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:18}).addTo(map);
const layer=L.layerGroup().addTo(map);
const bounds=L.latLngBounds([21.1,117.4],[27.1,123.0]);map.fitBounds(L.latLngBounds([21.8,118.1],[26.5,122.2]));
const canvas=document.createElement('canvas');canvas.width=190;canvas.height=223;
const ctx=canvas.getContext('2d');
let overlay=null;
function heat(samples){
 if(overlay){map.removeLayer(overlay);overlay=null;}
 if(!samples.length)return;
 const image=ctx.createImageData(canvas.width,canvas.height);
 const sw=map.options.crs.project(bounds.getSouthWest()),ne=map.options.crs.project(bounds.getNorthEast());
 for(let y=0;y<canvas.height;y++){for(let x=0;x<canvas.width;x++){
 const ll=map.options.crs.unproject(L.point(sw.x+(ne.x-sw.x)*(x+.5)/canvas.width,ne.y-(ne.y-sw.y)*(y+.5)/canvas.height));
 let sum=0,w=0,nearest=Infinity;
 for(const p of samples){const d=Math.hypot(ll.lat-p.lat,(ll.lng-p.lon)*.91);nearest=Math.min(nearest,d);if(d>.85)continue;const k=Math.exp(-d*d/Math.pow(+smooth.value/100,2));sum+=k*p.s;w+=k;}
 if(!w||nearest>.60)continue;
 const a=Math.min(1,Math.max(0,(.60-nearest)/.25))*sum/w/100;
 const i=(y*canvas.width+x)*4;image.data[i]=parseInt(color.value.slice(1,3),16);image.data[i+1]=parseInt(color.value.slice(3,5),16);image.data[i+2]=parseInt(color.value.slice(5,7),16);image.data[i+3]=Math.round(255*a*opacity.value/100);
 }}
 ctx.putImageData(image,0,0);overlay=L.imageOverlay(canvas.toDataURL(),bounds,{opacity:1,interactive:false}).addTo(map);
}

const points=[];
for(const [lat,west,east] of [[25.1,121.45,121.85],[24.85,121.05,121.85],[24.6,120.85,121.65],[24.35,120.65,121.65],[24.1,120.45,121.65],[23.85,120.35,121.45],[23.6,120.25,121.35],[23.35,120.15,121.35],[23.1,120.15,121.15],[22.85,120.25,121.05],[22.6,120.35,120.85],[22.35,120.55,120.85],[22.05,120.75,120.85]]){for(let lon=west;lon<=east+.001;lon+=.25)points.push([lat,+lon.toFixed(3)]);}
points.push([23.57,119.58],[23.65,119.60],[23.37,119.50],[24.43,118.32],[24.46,118.42],[24.43,118.24],[26.16,119.95],[26.22,120.00],[26.37,120.49],[22.67,121.48],[22.04,121.55],[22.34,120.37],[25.18,122.08],[21.90,120.85],[25.28,121.55]);
points.push([25.3,121.65],[25.15,122.0],[24.95,121.95],[24.65,121.85],[24.35,121.8],[23.85,121.65],[23.45,121.5],[22.95,121.3],[22.15,120.7]);
const localCount=points.length;
// Offshore samples for approximate sunward cloud screening.
for(let lat=20.5;lat<=28;lat+=.5){for(let lon=115;lon<=125.5;lon+=.5){points.push([lat,lon]);}}
function azimuth(lat,event,mode){const t=new Date(event+'+08:00');const day=(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate())-Date.UTC(t.getUTCFullYear(),0,0))/86400000;const dec=23.44*Math.sin(2*Math.PI*(day-81)/365)*Math.PI/180;const a=Math.acos(Math.max(-1,Math.min(1,Math.sin(dec)/Math.cos(lat*Math.PI/180))))*180/Math.PI;return mode==='sunrise'?a:360-a;}
function cloudAt(lat,lon,ms){let sum=0,w=0;for(let j=localCount;j<points.length;j++){const p=points[j],d=Math.hypot(lat-p[0],(lon-p[1])*.91);if(d>.65)continue;const h=data[j]?.hourly;if(!h)continue;let k=h.time.findIndex(t=>Math.abs(Date.parse(t+'+08:00')-ms)<=1800000);if(k<0)continue;const lo=h.cloud_cover_low[k],mid=h.cloud_cover_mid[k];if(!Number.isFinite(lo)||!Number.isFinite(mid))continue;const q=1/(.03+d*d);sum+=q*Math.max(lo,mid*.65)/100;w+=q;}return w?sum/w:null;}
function screen(lat,lon,ms,az){const rad=az*Math.PI/180;let sum=0,n=0;for(const km of [50,100,150,300]){const v=cloudAt(lat+km*Math.cos(rad)/111,lon+km*Math.sin(rad)/(111*Math.cos(lat*Math.PI/180)),ms);if(v!==null){sum+=v;n++;}}return n?sum/n:null;}
const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
const clamp=x=>Math.max(0,Math.min(1,x));
function score(v){const [lo,mid,hi,vis,rain,rh]=v;const cloud=1-Math.abs(clamp((hi+.65*mid)/100)-.55)/.55;return Math.round(100*clamp(cloud)*Math.pow(1-lo/100,1.4)*(.35+.65*clamp(vis/20000))*Math.exp(-rain)*(.8+.2*(1-rh/100)));}
const colors=['#64748b','#3b82f6','#22c55e','#eab308','#f97316','#dc2626'];
let data=null, fetched=0, busy=false, latest=[], selected=null;
const rays=L.layerGroup().addTo(map);
const analysis=document.createElement('section');analysis.className='footnote';analysis.innerHTML='<b>太陽方位與遠方雲層遮蔽分析</b><p>點選地圖任意位置查看分析。</p>';document.querySelector('.map-wrap').after(analysis);
function render(){layer.clearLayers();if(!data)return;let count=0;const samples=[];latest=samples;const now=Date.parse(date.value+'+08:00');if(!Number.isFinite(now)){heat([]);statusEl.textContent='請選擇有效時間';return;}for(let i=0;i<localCount;i++){const d=data[i], events=d.daily?.[period.value]||[];const event=events.find(t=>{const ms=Date.parse(t+'+08:00');return ms>=now&&ms<=now+86400000;});if(!event)continue;const ms=Date.parse(event+'+08:00');const times=d.hourly?.time||[];let k=-1,best=Infinity;times.forEach((t,j)=>{const diff=Math.abs(Date.parse(t+'+08:00')-ms);if(diff<best){best=diff;k=j;}});if(k<0||best>3600000)continue;const v=fields.map(f=>d.hourly[f]?.[k]);if(!v.every(Number.isFinite)||[v[0],v[1],v[2],v[5]].some(x=>x<0||x>100)||v[3]<0||v[4]<0)continue;const [lat,lon]=points[i];const az=azimuth(lat,event,period.value),block=screen(lat,lon,ms,az);const s=Math.round(score(v)*(1-(block??0)*shade.value/100));samples.push({lat,lon,s,event,v,az,block,index:i});/* L.circleMarker([lat,lon],{radius:9,stroke:false,fillOpacity:0}).bindPopup('潛勢指數：'+s+' / 100（非機率）<br>太陽方位：'+az.toFixed(1)+'°<br>遠方雲遮蔽代理值：'+(block===null?'無資料':Math.round(block*100)+'%')+'<br>日出／日落：'+event.replace('T',' ')+'<br>低／中／高雲：'+v.slice(0,3).join(' / ')+' %<br>能見度：'+(v[3]/1000).toFixed(1)+' km<br>降水：'+v[4]+' mm<br>濕度：'+v[5]+' %').addTo(layer); */count++;}heat(samples);if(selected)inspect(selected);statusEl.textContent=(period.value==='sunrise'?'晨間':'黃昏')+'｜未來24小時有效取樣 '+count+'/'+localCount+' 點｜資料取得：'+new Date(fetched).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'｜火燒雲預測指數';}
function inspect(ll){
 selected=ll;rays.clearLayers();
 const heading='<b>太陽方位與遠方雲層遮蔽分析</b><p>位置：'+ll.lat.toFixed(4)+'°N，'+ll.lng.toFixed(4)+'°E</p>';
 if(!latest.length){analysis.innerHTML=heading+'<p>尚無預報，請先取得氣象資料。</p>';return;}
 const near=latest.map(p=>({p,d:Math.hypot(ll.lat-p.lat,(ll.lng-p.lon)*.91)})).sort((a,b)=>a.d-b.d);
 if(near[0].d>.60){analysis.innerHTML=heading+'<p>超出有效氣象取樣範圍。</p>';return;}
 const p=near[0].p,ms=Date.parse(p.event+'+08:00'),az=azimuth(ll.lat,p.event,period.value),rad=az*Math.PI/180;
 let sum=0,w=0;for(const q of near){if(q.d>.85)continue;const k=Math.exp(-q.d*q.d/Math.pow(+smooth.value/100,2));sum+=k*q.p.s;w+=k;}
 const d=data[p.index].daily,day=p.event.slice(0,10),idx=d.time.indexOf(day);
 const fmt=t=>t?t.replace('T',' '):'無資料';
 const positions=[[ll.lat,ll.lng]],values=[];
 for(const km of [50,100,150,300]){const lat=ll.lat+km*Math.cos(rad)/111,lon=ll.lng+km*Math.sin(rad)/(111*Math.cos(ll.lat*Math.PI/180));positions.push([lat,lon]);const v=cloudAt(lat,lon,ms);values.push(v);L.circleMarker([lat,lon],{radius:5,color:'#fff',fillColor:v===null?'#888':v>.6?'#dc0000':'#ffb347',fillOpacity:1}).bindTooltip(km+' km：'+(v===null?'無資料':Math.round(v*100)+'%')).addTo(rays);}
 L.polyline(positions,{color:'#ffb347',weight:3,dashArray:'7 5'}).addTo(rays);L.circleMarker(ll,{radius:6,color:'#fff',fillColor:'#ffb347',fillOpacity:1}).addTo(rays);
 const valid=values.filter(v=>v!==null),block=valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:null;
 const h=data[p.index].hourly;
const k=h.time.reduce((best,t,i)=>Math.abs(Date.parse(t+'+08:00')-ms)<Math.abs(Date.parse(h.time[best]+'+08:00')-ms)?i:best,0);
const wc=h.weather_code?.[k];
const weather=wc==null?'無資料':wc===0?'晴朗':wc<=2?'晴時多雲':wc===3?'陰天':wc<=48?'霧':wc<=57?'毛毛雨':wc<=67?'雨':wc<=77?'雪':wc<=82?'陣雨':wc<=86?'陣雪':'雷雨';
const sunClear=block===null?null:Math.round(100*clamp(1-p.v[0]/100)*clamp(1-block)*clamp(p.v[3]/15000)*Math.exp(-p.v[4]));
const val=(key,unit)=>Number.isFinite(h[key]?.[k])?h[key][k]+unit:'無資料';
const index=Math.round(sum/w),grade=index>=90?'極高':index>=80?'很高':index>=60?'高':index>=40?'普通':index>=20?'偏低':'極低';
const advice=index>=60?'可優先考慮開闊地點，提前30至45分鐘抵達並持續觀察雲況。':index>=40?'建議保留彈性，出發前再次確認天空及降雨狀況。':'不建議只為火燒雲長途移動，可考慮其他攝影主題。';
const extra='<p><b>火燒雲預測指數：</b>'+index+' / 100｜'+grade+'</p><p><b>攝影建議：</b>'+advice+'</p><p><b>'+ (period.value==='sunset'?'日落':'日出')+'完整度指數：</b>'+ (sunClear===null?'無資料':sunClear+' / 100')+'。</p><p><b>天氣概況：</b>'+weather+'｜氣溫 '+val('temperature_2m','°C')+'｜風速 '+val('wind_speed_10m',' km/h')+'｜降雨機率 '+val('precipitation_probability','%')+'<br>低／中／高雲 '+p.v.slice(0,3).join(' / ')+'%｜能見度 '+(p.v[3]/1000).toFixed(1)+' km｜降水 '+p.v[4]+' mm｜濕度 '+p.v[5]+'%</p>';
const bars=values.map((v,i)=>'<div style="margin:8px 0">'+[50,100,150,300][i]+' km：'+(v===null?'無資料':Math.round(v*100)+'%')+'<div style="background:#8883;height:10px;border-radius:5px"><div style="background:#e65a45;height:10px;border-radius:5px;width:'+((v??0)*100)+'%"></div></div></div>').join('');
 analysis.innerHTML=heading+'<p>日出：'+fmt(d.sunrise[idx])+'<br>日落：'+fmt(d.sunset[idx])+'<br>太陽方位：'+az.toFixed(1)+'°（正北 0°）<br>遠方雲遮蔽代理值：'+(block===null?'無資料':Math.round(block*100)+'%')+'</p>'+extra+bars+'<p>分析簡述：'+(block===null?'遠方雲資料不足。':block>.65?'太陽方向低中雲偏多，可能阻礙照明。':block>.35?'太陽方向有部分雲層，可能影響照明。':'太陽方向雲遮蔽代理值偏低。')+' 日出日落採最近氣象取樣點，時間為台灣 UTC+8；遮蔽為近似分析。</p>';
 L.popup({maxWidth:320,minWidth:210,maxHeight:Math.max(100,Math.min(320,map.getSize().y-100)),autoPan:true}).setLatLng(ll).setContent('<div style="font-size:12px;line-height:1.55;color:#253142;overflow-wrap:anywhere"><b style="font-size:14px;color:#b92323">火燒雲預測指數：'+index+' / 100｜'+grade+'</b><br>日出：'+fmt(d.sunrise[idx])+'<br>日落：'+fmt(d.sunset[idx])+'<br>太陽方位：'+az.toFixed(1)+'°<br><b>'+(period.value==='sunset'?'日落':'日出')+'完整度指數：</b>'+(sunClear===null?'無資料':sunClear+' / 100')+'<hr style="border:0;border-top:1px solid #ddd;margin:7px 0"><b>天氣概況：</b>'+weather+'｜'+val('temperature_2m','°C')+'<br>風速：'+val('wind_speed_10m',' km/h')+'｜降雨機率：'+val('precipitation_probability','%')+'<br>低／中／高雲：'+p.v.slice(0,3).join(' / ')+'%<br>能見度：'+(p.v[3]/1000).toFixed(1)+' km｜濕度：'+p.v[5]+'%<br>降水：'+p.v[4]+' mm<hr style="border:0;border-top:1px solid #ddd;margin:7px 0"><b>攝影建議：</b>'+advice+'<br><span style="color:#666;font-size:11px">完整遮蔽分析見地圖下方</span></div>').openOn(map);
}
map.on('click',e=>inspect(e.latlng));
gps.addEventListener('submit',async e=>{e.preventDefault();const raw=gpsInput.value.trim().split(/[,，\s]+/);const [lat,lon]=raw.map(Number);if(raw.length!==2||!Number.isFinite(lat)||!Number.isFinite(lon)||lat<21.1||lat>27.1||lon<117.4||lon>123){gpsStatus.textContent='請輸入預報範圍內的十進位緯度、經度，例如 24.1477, 120.6736';return;}gpsStatus.textContent='已定位：'+lat.toFixed(5)+', '+lon.toFixed(5);const ll=L.latLng(lat,lon);map.setView(ll,Math.max(map.getZoom(),10));inspect(ll);if(!data&&!busy)await load();});
async function load(){if(busy)return;if(data&&Date.now()-fetched<3600000){render();return;}busy=true;button.disabled=true;statusEl.textContent='正在取得真實氣象資料…';try{const out=[];for(let i=0;i<points.length;i+=20){const p=points.slice(i,i+20);const q=new URLSearchParams({latitude:p.map(x=>x[0]).join(','),longitude:p.map(x=>x[1]).join(','),hourly:[...fields,'weather_code','temperature_2m','wind_speed_10m','precipitation_probability'].join(','),daily:'sunrise,sunset',timezone:'Asia/Taipei',forecast_days:'3'});const res=await fetch('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(25000)});if(!res.ok)throw Error('氣象服務 HTTP '+res.status);const raw=await res.json();const a=Array.isArray(raw)?raw:[raw];if(a.length!==p.length)throw Error('氣象資料點數不符');out.push(...a);}data=out;fetched=Date.now();render();}catch(e){layer.clearLayers();latest=[];heat([]);rays.clearLayers();if(selected)inspect(selected);statusEl.textContent='無法取得氣象資料：'+e.message+'。請稍後再試。';}finally{busy=false;button.disabled=false;}}
for(const el of [color,opacity,smooth,shade])el.addEventListener('change',()=>{saveSettings();updateLegend();render();});date.addEventListener('change',render);period.addEventListener('change',render);button.addEventListener('click',load);load();
}
