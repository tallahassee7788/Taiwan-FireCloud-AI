// V1.4 experimental non-commercial weather forecast preview.
const statusEl=document.getElementById('status'), period=document.getElementById('period'), date=document.getElementById('validAt'), button=document.getElementById('load');
document.querySelector('.tag').textContent='V4.9.4 Build 20261209.15 / D1 V1.8.5 · EXPERIMENTAL';
document.querySelector('.hero p:not(.eyebrow)').textContent='真實數值天氣預報｜晨昏火燒雲預測指數';
date.parentElement.hidden=false;
function forecastBounds(now=Date.now()){const day=Math.floor((now+8*3600000)/86400000)*86400000-8*3600000;return {min:day-86400000,max:day+3*86400000-60000};}
date.parentElement.firstChild.textContent='預測日期（台灣時間，昨日、今日及後兩日）';
date.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date()).replace(' ','T');date.min=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(forecastBounds().min)).replace(' ','T');
const taiwanHour=Number(date.value.slice(11,13));period.value=taiwanHour>=9&&taiwanHour<20?'sunset':'sunrise';
const maxDate=new Date(forecastBounds().max);date.max=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(maxDate).replace(' ','T');
button.textContent='取得氣象預報';
const note=document.querySelector('.footnote');
note.innerHTML='<b>資料與限制</b><p>火燒雲預測指數與日出／日落完整度均為未經歷史實況校準的經驗指標，並非發生或可見機率。攝影建議僅供行程參考。氣象來源：<a style="color:#ffb487" href="https://open-meteo.com/">Open-Meteo</a> 自動選模，非商業測試。約 20–30 km 本地取樣，約 3 km 顯示像素插值，非原生 3 km 氣象網格。遠方 50/100/150/300 km 太陽方向低中雲代理遮蔽，非實際光線追蹤；未納入地形、雲底高度；V4.9 僅實驗性 CWA 即時濕度偏差修正。透明可能為零值或無資料，近海亦可能著色。</p>';
const legend=document.createElement('div');legend.style.cssText='margin-top:12px;font-size:12px';legend.innerHTML='<div style="height:12px;border-radius:6px;background:linear-gradient(90deg,rgba(255,0,60,0),rgba(255,0,60,0.75))"></div><div style="display:flex;justify-content:space-between"><span>0 低</span><span>50</span><span>100 高</span></div>';statusEl.after(legend);
const panel=document.createElement('details');panel.innerHTML='<summary>熱力圖色階與分析設定</summary><div class="heat-settings-grid"><label>顏色 <input id="heatColor" type="color" value="#ff003c"></label><label>透明度 <input id="heatOpacity" type="range" min="10" max="100" value="75"></label><label>平滑距離 <input id="heatSmooth" type="range" min="15" max="45" value="25"></label><label>遠方遮蔽權重 <input id="shadeWeight" type="range" min="0" max="100" value="60"></label></div>';legend.after(panel);
const color=document.getElementById('heatColor'),opacity=document.getElementById('heatOpacity'),smooth=document.getElementById('heatSmooth'),shade=document.getElementById('shadeWeight');
const clock=document.createElement('span');date.after(clock);
date.hidden=true;date.style.display='none';
const picker=document.createElement('span');picker.style.cssText='display:flex;flex-wrap:nowrap;gap:5px;align-items:center;min-width:0';
const daySelect=document.createElement('input');daySelect.type='date';daySelect.setAttribute('aria-label','日期');daySelect.min=date.min.slice(0,10);daySelect.max=date.max.slice(0,10);daySelect.value=date.value.slice(0,10);
daySelect.style.cssText='width:145px;min-width:0;flex:1';clock.hidden=true;clock.style.display='none';picker.append(daySelect);date.after(picker);
function syncTime(){daySelect.min=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(forecastBounds().min));daySelect.max=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(forecastBounds().max));if(!daySelect.value||daySelect.value<daySelect.min)daySelect.value=daySelect.min;if(daySelect.value>daySelect.max)daySelect.value=daySelect.max;date.value=daySelect.value+'T00:00';showClock();date.dispatchEvent(new Event('change'));}
daySelect.addEventListener('change',syncTime);
date.value=daySelect.value+'T00:00';
function showClock(){clock.textContent=date.value.replace('T',' ')+' UTC+8';}showClock();date.addEventListener('input',showClock);
const uiStyle=document.createElement('style');uiStyle.textContent='.controls{grid-template-columns:minmax(90px,120px) minmax(275px,1fr) auto;align-items:end;gap:8px}.controls select,.controls input,.controls button{min-height:36px;font-size:13px}.controls button{white-space:nowrap;padding:6px 12px}.forecast-tools{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-top:10px}.forecast-tools details{flex:1 1 220px}.gps-search{flex:1 1 300px;display:flex;gap:6px;align-items:center}.gps-search input{min-width:0;min-height:36px;font-size:13px}.gps-search button{width:auto;white-space:nowrap;min-height:36px;font-size:13px;padding:6px 12px}@media(max-width:640px){.controls{grid-template-columns:1fr auto}.controls label:nth-child(2){grid-column:1/-1;grid-row:2}.controls button{grid-column:2;grid-row:1}.gps-search{flex-basis:100%}}';uiStyle.textContent+='.forecast-tools{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);position:relative;gap:0 12px}.forecast-tools>details{display:contents}.forecast-tools>details>summary{grid-column:1;grid-row:1;align-self:center}.forecast-tools>.gps-search{grid-column:2;grid-row:1;min-width:0}.heat-settings-grid{grid-column:1/-1;grid-row:2;display:grid;grid-template-columns:64px repeat(3,minmax(0,1fr));gap:12px;padding:4px 10px 10px;align-items:start}.forecast-tools>details:not([open])>.heat-settings-grid{display:none}.heat-settings-grid label{display:flex;flex-direction:column;gap:5px;min-width:0}.heat-settings-grid input[type=range]{width:100%;min-width:0;margin:0}.heat-settings-grid input[type=color]{width:64px;max-width:100%}@media(max-width:640px){.forecast-tools{grid-template-columns:1fr}.forecast-tools>.gps-search{grid-column:1;grid-row:2}.heat-settings-grid{grid-row:3;grid-template-columns:64px minmax(0,1fr)}.heat-settings-grid label:nth-child(n+3){grid-column:1/-1}}';document.head.append(uiStyle);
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
// V4.9.4 device location: opt-in, ephemeral, no location upload.
function deviceFix(p,now){
 const {latitude:lat,longitude:lon,accuracy}=p?.coords||{};
 if(![lat,lon,accuracy,p?.timestamp,now].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||accuracy<0||now-p.timestamp>60000||p.timestamp>now+5000)return null;
 return {lat,lon,accuracy};
}
const devicePane=map.createPane('deviceLocation');devicePane.style.zIndex='680';devicePane.style.pointerEvents='none';
const deviceControl=L.control({position:'bottomright'});
let deviceDot=null,deviceCircle=null,deviceEpoch=0;
deviceControl.onAdd=()=>{
 const el=L.DomUtil.create('div');
 const btn=L.DomUtil.create('button','',el);btn.type='button';btn.setAttribute('aria-label','定位我的位置');btn.title='定位我的位置';
 btn.style.cssText='width:48px;height:48px;padding:8px;border:0;border-radius:12px;background:white;color:#1684ff;display:grid;place-items:center;box-shadow:0 1px 6px #0004;cursor:pointer';
 btn.innerHTML='<svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="16" cy="16" r="11"/><path d="M16 1v5M16 26v5M1 16h5M26 16h5"/><circle cx="16" cy="16" r="5" fill="currentColor" stroke="none"/></svg>';
 L.DomEvent.disableClickPropagation(el);L.DomEvent.disableScrollPropagation(el);
 const status=L.DomUtil.create('span','',el);status.setAttribute('role','status');status.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
 function state(message,error=false){status.textContent=message;btn.title=message;btn.style.color=error?'#dc2626':'#1684ff';btn.disabled=false;btn.removeAttribute('aria-busy');}
 btn.onclick=()=>{
  if(!window.isSecureContext||!navigator.geolocation){state('定位不可用，請手動輸入 GPS',true);return;}
  const epoch=++deviceEpoch;btn.disabled=true;btn.setAttribute('aria-busy','true');btn.style.color='#94a3b8';status.textContent='定位中';
  try{navigator.geolocation.getCurrentPosition(p=>{
   if(epoch!==deviceEpoch)return;const f=deviceFix(p,Date.now());if(!f){state('定位資料無效，請重試',true);return;}
   const ll=L.latLng(f.lat,f.lon);
   if(!deviceDot){deviceCircle=L.circle(ll,{pane:'deviceLocation',radius:f.accuracy,color:'#60a5fa',fillColor:'#258aff',fillOpacity:.18,weight:1,interactive:false}).addTo(map);deviceDot=L.circleMarker(ll,{pane:'deviceLocation',radius:8,color:'#fff',weight:3,fillColor:'#1684ff',fillOpacity:1,interactive:false}).addTo(map);}
   else{deviceDot.setLatLng(ll);deviceCircle.setLatLng(ll).setRadius(f.accuracy);}
   map.setView(ll,Math.max(map.getZoom(),10));
   state('已定位；精度約 '+Math.round(f.accuracy)+' m');
   if(parseGps(f.lat.toFixed(7)+','+f.lon.toFixed(7))){gpsInput.value=f.lat.toFixed(6)+', '+f.lon.toFixed(6);map.fire('click',{latlng:ll});}
  },e=>{if(epoch===deviceEpoch)state(e.code===1?'定位權限遭拒':e.code===2?'無法取得位置':'定位逾時，請重試',true);},{enableHighAccuracy:true,maximumAge:0,timeout:20000});}catch{state('定位失敗，請重試',true);}
 };
 window.addEventListener('pagehide',()=>{deviceEpoch++;state('定位我的位置');});
 return el;
};
deviceControl.addTo(map);


const satPane=map.createPane('satellite');satPane.style.zIndex=350;satPane.style.pointerEvents='none';
const satGroup=L.layerGroup().addTo(map);
const satControl=L.control({position:'topright'});
satControl.onAdd=()=>{const el=L.DomUtil.create('div');el.style.cssText='background:white;color:#222;padding:9px;border-radius:6px;max-width:220px;font-size:12px';el.innerHTML='<b>中央氣象署衛星疊圖</b><select aria-label="衛星圖層" style="color:#222;background:white;min-height:30px"><option value="">關閉</option><option value="O-B0030-002">東亞紅外線色調強化雲圖</option><option value="O-B0033-003">紅外線黑白（KMZ）</option><option value="O-B0033-004">可見光黑白（KMZ）</option></select><label>透明度 <output>50%</output> <input type="range" min="0" max="100" value="50"></label><div role="status">即時觀測，非未來預報</div>';L.DomEvent.disableClickPropagation(el);L.DomEvent.disableScrollPropagation(el);const sel=el.querySelector('select'),alpha=el.querySelector('input'),msg=el.querySelector('[role=status]');let seq=0;const defaults={sx:1.35,sy:1.25,dx:18,dy:5};let cal={...defaults};try{const stored=JSON.parse(localStorage.getItem('sat-calibration')||'{}');for(const k of Object.keys(defaults)){if(Number.isFinite(stored[k]))cal[k]=Math.max(k.startsWith('s')?.5:-150,Math.min(k.startsWith('s')?2.5:150,stored[k]));}}catch{}const panel=document.createElement('details');panel.style.cssText='margin-top:6px;max-height:230px;overflow:auto';panel.innerHTML='<summary>衛星對位微調（暫定）</summary>';const controls={};for(const [k,label,min,max,step] of [['sx','水平取樣倍率',.5,2.5,.01],['sy','垂直取樣倍率',.5,2.5,.01],['dx','水平取樣偏移 km',-150,150,1],['dy','垂直取樣偏移 km',-150,150,1]]){const row=document.createElement('label');row.style.cssText='display:block;margin:4px 0';row.textContent=label;const input=document.createElement('input');input.type='number';input.min=min;input.max=max;input.step=step;input.value=cal[k];input.style.cssText='width:100%;min-height:26px;color:#222;background:white';row.append(input);panel.append(row);controls[k]=input;}const hint=document.createElement('div');hint.textContent='倍率越大影像越小；水平正值向西、垂直正值向南。僅適用色調強化圖。有效數值修改後自動套用並儲存。';panel.append(hint);const apply=document.createElement('button');apply.type='button';apply.textContent='套用並儲存';const reset=document.createElement('button');reset.type='button';reset.textContent='恢復 V2.9';panel.append(reset);panel.open=false;el.append(panel);const satelliteDetails=document.createElement('details');satelliteDetails.open=false;const satelliteSummary=document.createElement('summary');satelliteSummary.textContent='中央氣象署衛星疊圖';satelliteSummary.style.cssText='cursor:pointer;font-weight:bold;white-space:nowrap';satelliteDetails.append(satelliteSummary);const satelliteBody=document.createElement('div');satelliteBody.style.marginTop='6px';el.querySelector('b').remove();while(el.firstChild)satelliteBody.append(el.firstChild);satelliteDetails.append(satelliteBody);el.append(satelliteDetails);function persistCal(){try{localStorage.setItem('sat-calibration',JSON.stringify(cal));}catch{}if(sel.value==='O-B0030-002')refresh();}apply.onclick=()=>{for(const k of Object.keys(controls)){const i=controls[k],v=i.valueAsNumber;if(!Number.isFinite(v)||v<Number(i.min)||v>Number(i.max)){i.reportValidity();return;}}for(const k of Object.keys(controls))cal[k]=controls[k].valueAsNumber;persistCal();};let calTimer;for(const i of Object.values(controls)){i.addEventListener('input',()=>{clearTimeout(calTimer);calTimer=setTimeout(()=>{if(Object.values(controls).every(v=>Number.isFinite(v.valueAsNumber)&&v.validity.valid))apply.onclick();},450);});i.addEventListener('change',()=>{clearTimeout(calTimer);if(Object.values(controls).every(v=>Number.isFinite(v.valueAsNumber)&&v.validity.valid))apply.onclick();});}reset.onclick=()=>{clearTimeout(calTimer);cal={...defaults};for(const k of Object.keys(controls))controls[k].value=cal[k];persistCal();};try{const s=JSON.parse(localStorage.getItem('sat-settings')||'{}');if([...sel.options].some(o=>o.value===s.id))sel.value=s.id;alpha.value=s.alpha??50;}catch{}function save(){try{localStorage.setItem('sat-settings',JSON.stringify({id:sel.value,alpha:alpha.value}));}catch{}}el.querySelector('output').textContent=alpha.value+'%';alpha.oninput=()=>{el.querySelector('output').textContent=alpha.value+'%';save();satGroup.eachLayer(l=>l.setOpacity(alpha.value/100));};async function refresh(){const token=++seq;satGroup.clearLayers();save();if(!sel.value){msg.textContent='衛星圖層已關閉';return;}msg.textContent='讀取官方 KMZ…';try{const id=sel.value;const base='https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/'+id;if(id==='O-B0030-002'){
const img=new Image();img.crossOrigin='anonymous';await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('尚未發布衛星快照，請確認 GitHub Actions 與 Cloudflare 部署'));img.src='./satellite/O-B0030-002.jpg?t='+Math.floor(Date.now()/600000);});
if(!img.naturalWidth||!img.naturalHeight)throw Error('影像尺寸無效');
const rad=Math.PI/180, n=Math.log(Math.cos(30*rad)/Math.cos(60*rad))/Math.log(Math.tan(Math.PI/4+60*rad/2)/Math.tan(Math.PI/4+30*rad/2)),F=Math.cos(30*rad)*Math.pow(Math.tan(Math.PI/4+30*rad/2),n)/n;
function lcc(lat,lon){const rho=F/Math.pow(Math.tan(Math.PI/4+lat*rad/2),n),theta=n*(lon-128.5)*rad;return [rho*Math.sin(theta),F-rho*Math.cos(theta)];}
const sw=lcc(-1.503,102.111),ne=lcc(48.589,155.270);
const src=document.createElement('canvas');src.width=img.naturalWidth;src.height=img.naturalHeight;const sc=src.getContext('2d');sc.drawImage(img,0,0);const pixels=sc.getImageData(0,0,src.width,src.height).data;
const crop=L.latLngBounds([20,114],[29,127]),cn=document.createElement('canvas');cn.width=650;cn.height=500;const ctx=cn.getContext('2d'),out=ctx.createImageData(cn.width,cn.height),a=map.options.crs.project(crop.getSouthWest()),b=map.options.crs.project(crop.getNorthEast());
for(let y=0;y<cn.height;y++)for(let x=0;x<cn.width;x++){const ll=map.options.crs.unproject(L.point(a.x+(b.x-a.x)*(x+.5)/cn.width,b.y-(b.y-a.y)*(y+.5)/cn.height));const anchor=map.options.crs.project(L.latLng(23.7,120.8)), pos=map.options.crs.project(ll), sample=map.options.crs.unproject(L.point(anchor.x+(pos.x-anchor.x)*cal.sx+cal.dx*1000,anchor.y+(pos.y-anchor.y)*cal.sy+cal.dy*1000)),q=lcc(sample.lat,sample.lng),u=Math.floor(src.width*(q[0]-sw[0])/(ne[0]-sw[0])),v=Math.floor(src.height*(ne[1]-q[1])/(ne[1]-sw[1]));if(u<0||u>=src.width||v<0||v>=src.height)continue;const i=(y*cn.width+x)*4,j=(v*src.width+u)*4;out.data.set(pixels.subarray(j,j+4),i);}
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
function rawScore(v){const [lo,mid,hi,vis,rain,rh]=v;const cloud=1-Math.abs(clamp((hi+.65*mid)/100)-.55)/.55;return 100*clamp(cloud)*Math.pow(1-lo/100,1.4)*(.35+.65*clamp(vis/20000))*Math.exp(-rain)*(.8+.2*(1-rh/100));}
function score(v){return Math.round(rawScore(v));}
const colors=['#64748b','#3b82f6','#22c55e','#eab308','#f97316','#dc2626'];
let data=null, fetched=0, busy=false, latest=[], selected=null;
function targetTime(){const p=selected&&latest.length?latest.reduce((a,b)=>Math.hypot(b.lat-selected.lat,b.lon-selected.lng)<Math.hypot(a.lat-selected.lat,a.lon-selected.lng)?b:a):latest[0];return p?Date.parse(p.event+'+08:00'):NaN;}
const rays=L.layerGroup().addTo(map);
const analysis=document.createElement('section');analysis.className='footnote';analysis.innerHTML='<b>太陽方位與遠方雲層遮蔽分析</b><p>點選地圖任意位置查看分析。</p>';document.querySelector('.map-wrap').after(analysis);

// V4.9 experimental near-term humidity bias correction, no new provider requests.
let fusionStations=[];
function fuseHumidity(lat,lon,event,now,v,stations,model){
 const lead=(event-now)/3600000;
 const unchanged={v:v.slice(),weight:0,count:0,distance:null,bias:0};
 if(lead<0||lead>=3||!Number.isFinite(model))return unchanged;
 const matches=[];
 for(const s of stations){
  const age=(now-Date.parse(s.observed_at))/3600000;
  if(!Number.isFinite(age)||age<0||age>=3||!Number.isFinite(s.lat)||!Number.isFinite(s.lon)||!Number.isFinite(s.humidity_pct)||s.humidity_pct<0||s.humidity_pct>100)continue;
  const km=111.2*Math.hypot(s.lat-lat,(s.lon-lon)*Math.cos(lat*Math.PI/180));
  if(km>=15)continue;
  const w=(1-km/15)*(1-age/3);if(w>0)matches.push({km,w,rh:s.humidity_pct});
 }
 matches.sort((a,b)=>a.km-b.km);const near=matches.slice(0,3);
 if(!near.length)return unchanged;
 const sum=near.reduce((a,s)=>a+s.w,0),rh=near.reduce((a,s)=>a+s.w*s.rh,0)/sum;
 const weight=.2*(1-lead/3)*Math.max(...near.map(s=>s.w));
 const bias=Math.max(-20,Math.min(20,rh-model));const adjusted=v.slice();adjusted[5]=Math.max(0,Math.min(100,v[5]+weight*bias));
 return {v:adjusted,weight,count:near.length,distance:near[0].km,bias};
}
async function loadFusionStations(){
 try{const get=async path=>{const r=await fetch(path,{cache:'no-cache',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};const [j,h]=await Promise.all([get('./weather/cwa.json'),get('./weather/cwa-health.json')]);if(h.status!=='healthy'||h.freshness_limit_minutes!==180||!Array.isArray(j.stations)||h.fresh_stations!==j.stations.length||Date.parse(h.checked_at)!==Date.parse(j.generated_at))throw Error('CWA snapshot mismatch');fusionStations=j.stations;}catch{fusionStations=[];}
}
function cwaHealthLabel(stations, now){const n=stations.filter(s=>{const age=now-Date.parse(s.observed_at);return Number.isFinite(age)&&age>=0&&age<10800000&&Number.isFinite(s.humidity_pct)&&s.humidity_pct>=0&&s.humidity_pct<=100&&Number.isFinite(s.lat)&&Number.isFinite(s.lon);}).length;return n?`CWA 新鮮測站 ${n} 站｜可選融合`:"CWA 暫無新鮮有效資料｜僅使用氣象模型";}
const fusionControl=document.createElement('label');fusionControl.style.cssText='display:block;margin:8px 0';const fusionToggle=document.createElement('input');fusionToggle.type='checkbox';fusionToggle.checked=true;fusionToggle.style.width='auto';fusionControl.append(fusionToggle,document.createTextNode(' V4.9 CWA 即時濕度融合（實驗）'));statusEl.before(fusionControl);const cwaHealth=document.createElement('div');cwaHealth.setAttribute('role','status');fusionControl.after(cwaHealth);cwaHealth.textContent=cwaHealthLabel(fusionStations,Date.now());fusionToggle.addEventListener('change',()=>render());



const cwaCompare=document.createElement('details');
cwaCompare.innerHTML='<summary>CWA 融合效果比較</summary><p>同一預報與測站快照；獨立比較，不受主圖融合開關影響。差值圖顯示未取整指數差，放大色階以辨識微小變化；主圖整數指數與權重不變。</p><div data-stats role="status"></div><div data-maps style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px"></div><p data-point role="status">點選任一比較地圖或主地圖查看最近取樣點。</p>';
cwaHealth.after(cwaCompare);
const compareMaps=[];
for(const [label,key] of [['融合前','baseline'],['融合後','after'],['差值（紅升／藍降）','delta']]){
 const wrap=document.createElement('div');if(key==='delta')wrap.style.gridColumn='1/-1';
 const title=document.createElement('div');title.textContent=label;const el=document.createElement('div');el.style.cssText='height:360px;width:100%;background:#24313c';wrap.append(title,el);cwaCompare.querySelector('[data-maps]').append(wrap);compareMaps.push({el,key,map:null,overlay:null,marker:null});
}
function cwaComparisonStats(rows){
 const ds=rows.map(p=>p.afterRaw-p.baselineRaw),n=ds.length;
 return {n,changed:rows.filter(p=>p.after!==p.baseline).length,rawChanged:ds.filter(d=>Math.abs(d)>1e-9).length,eligible:rows.filter(p=>p.comparisonFusion.weight>0).length,max:n?Math.max(...ds.map(Math.abs)):0,mean:n?ds.reduce((a,b)=>a+b,0)/n:0,mae:n?ds.reduce((a,b)=>a+Math.abs(b),0)/n:0};
}
function comparePoint(ll){
 const out=cwaCompare.querySelector('[data-point]');
 const p=latest.reduce((a,b)=>!a||Math.hypot(b.lat-ll.lat,(b.lon-ll.lng)*.91)<Math.hypot(a.lat-ll.lat,(a.lon-ll.lng)*.91)?b:a,null);
 if(!p||Math.hypot(p.lat-ll.lat,(p.lon-ll.lng)*.91)>.60){out.textContent='超出有效取樣範圍或尚無預報';return;}
 const f=p.comparisonFusion;
 out.textContent='最近取樣 '+p.lat.toFixed(3)+', '+p.lon.toFixed(3)+'｜原始 '+p.baseline+' → 融合 '+p.after+'｜差值 '+(p.after-p.baseline)+'｜未取整差 '+(p.afterRaw-p.baselineRaw).toFixed(4)+'｜濕度修正 '+(f.v[5]-p.v[5]).toFixed(2)+' 百分點｜CWA '+f.count+' 站';
 for(const m of compareMaps)if(m.map){if(m.marker)m.marker.setLatLng([p.lat,p.lon]);else m.marker=L.circleMarker([p.lat,p.lon],{radius:5,color:'#fff',fillColor:'#f59e0b',fillOpacity:1}).addTo(m.map);}
}
function refreshCwaCompare(){
 if(!cwaCompare.open)return;
 const s=cwaComparisonStats(latest);
 cwaCompare.querySelector('[data-stats]').textContent=s.n?'有效 '+s.n+'/'+localCount+' 點｜符合融合 '+s.eligible+' 點｜整數指數改變 '+s.changed+' 點｜未取整改變 '+s.rawChanged+' 點｜最大絕對差 '+s.max.toFixed(4)+'｜平均有號差 '+s.mean.toFixed(4)+'｜平均絕對差 '+s.mae.toFixed(4)+'｜未取整差值色階 ±'+Math.max(.001,s.max).toFixed(4)+' 分（放大顯示）':'尚無有效預報';
 for(const m of compareMaps){
  if(!m.map){m.map=L.map(m.el,{attributionControl:true,zoomControl:true}).fitBounds(bounds);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:18}).addTo(m.map);m.map.on('click',e=>comparePoint(e.latlng));}
  m.map.invalidateSize();if(!m.fitted){m.map.setView([23.65,120.35],7);m.fitted=true;}if(m.overlay){m.map.removeLayer(m.overlay);m.overlay=null;}if(m.dots)m.dots.clearLayers();else m.dots=L.layerGroup().addTo(m.map);if(!s.n)continue;
  const cv=document.createElement('canvas');cv.width=canvas.width;cv.height=canvas.height;const cx=cv.getContext('2d'),im=cx.createImageData(cv.width,cv.height),sw=map.options.crs.project(bounds.getSouthWest()),ne=map.options.crs.project(bounds.getNorthEast());
  for(let y=0;y<cv.height;y++)for(let x=0;x<cv.width;x++){
   const ll=map.options.crs.unproject(L.point(sw.x+(ne.x-sw.x)*(x+.5)/cv.width,ne.y-(ne.y-sw.y)*(y+.5)/cv.height));let sum=0,w=0,nearest=Infinity;
   for(const p of latest){const d=Math.hypot(ll.lat-p.lat,(ll.lng-p.lon)*.91);nearest=Math.min(nearest,d);if(d>.85)continue;const k=Math.exp(-d*d/Math.pow(+smooth.value/100,2));sum+=k*(m.key==='delta'?p.afterRaw-p.baselineRaw:p[m.key]);w+=k;}
   if(!w||nearest>.60)continue;const v=sum/w,i=(y*cv.width+x)*4,delta=m.key==='delta',rgb=delta?(v>=0?[239,68,68]:[59,130,246]):[1,3,5].map(j=>parseInt(color.value.slice(j,j+2),16));
   im.data.set([...rgb,Math.round(255*Math.min(1,Math.max(0,(.60-nearest)/.25))*Math.abs(v)/(delta?Math.max(.001,s.max):100)*opacity.value/100)],i);
  }
  cx.putImageData(im,0,0);m.overlay=L.imageOverlay(cv.toDataURL(),bounds,{interactive:false}).addTo(m.map);
  if(m.key==='delta')for(const p of latest){const d=p.afterRaw-p.baselineRaw;if(Math.abs(d)<=1e-9)continue;const col=d>0?'#ef4444':'#2563eb';L.circleMarker([p.lat,p.lon],{radius:3+5*Math.sqrt(Math.abs(d)/Math.max(.001,s.max)),color:col,weight:1,fillColor:col,fillOpacity:.85}).bindTooltip('未取整差值 '+d.toFixed(4)+' 分').on('click',()=>comparePoint(L.latLng(p.lat,p.lon))).addTo(m.dots);}
  else for(const p of latest)L.circleMarker([p.lat,p.lon],{radius:2.5,color:'#64748b',weight:1,fillColor:color.value,fillOpacity:Math.max(.08,p[m.key]/100)}).bindTooltip('指數 '+p[m.key]).on('click',()=>comparePoint(L.latLng(p.lat,p.lon))).addTo(m.dots);
 }
 if(selected)comparePoint(selected);
}
cwaCompare.addEventListener('toggle',refreshCwaCompare);

const motionLayer=L.layerGroup();
const motionPanel=document.createElement('details');
motionPanel.innerHTML='<summary>V4.9.3.6 衛星紋理移動向量（實驗）</summary><label style="display:flex;align-items:center;justify-content:flex-start;gap:8px"><input type="checkbox" style="width:18px;height:18px;flex:0 0 18px;margin:0" aria-label="顯示移動向量">顯示移動向量箭頭倍率</label><label><select aria-label="箭頭倍率"><option value="1">1×</option><option value="3">3×</option><option value="5">5×</option><option value="10">10×</option></select></label><p role="status">預設關閉；不影響預報</p>';
statusEl.before(motionPanel);
const motionCheck=motionPanel.querySelector('input'),motionMsg=motionPanel.querySelector('[role=status]');
const motionScale=motionPanel.querySelector('select');motionScale.addEventListener('change',refreshMotion);
let motionSeq=0;
async function refreshMotion(){
 const seq=++motionSeq;motionLayer.clearLayers();
 if(!motionCheck.checked){map.removeLayer(motionLayer);return;}
 motionLayer.addTo(map);
 try{
  const r=await fetch('./satellite/motion/vectors.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);
  const j=await r.json();if(seq!==motionSeq||!motionCheck.checked)return;
  const age=Date.now()-Date.parse(j.observation_at);
  if(!Number.isFinite(age)||age<0)throw Error('衛星影像時間無效');
  if(age>3600000)throw Error('衛星向量已過期（'+Math.floor(age/60000)+' 分鐘；上限60分鐘），等待下一次晨昏擷取');
  if(j.verified!==true&&!(j.experimental===true&&j.time_quality==='metadata_bracketed'))throw Error('雙影像時間可信度不足');
  if(!Array.isArray(j.vectors)||!j.vectors.length)throw Error('尚無合格雙影像移動向量');
  let count=0;const occupied=new Set();
  for(const v of j.vectors.slice(0,1000)){
   if(![v.lat,v.lon,v.speed_kmh,v.direction_deg,v.quality].every(Number.isFinite)||v.lat<20||v.lat>29||v.lon<114||v.lon>127||v.speed_kmh<1||v.speed_kmh>200||v.quality<.6||v.direction_deg<0||v.direction_deg>=360)continue;
   if(!irVector(v))continue;
   const pixel=map.latLngToContainerPoint([v.lat,v.lon]),cell=Math.floor(pixel.x/32)+':'+Math.floor(pixel.y/32);
   if(occupied.has(cell))continue;occupied.add(cell);
   const color=v.speed_kmh<10?'#38bdf8':v.speed_kmh<30?'#22c55e':v.speed_kmh<60?'#eab308':v.speed_kmh<100?'#f97316':'#ef4444',opacity=.35+.65*(v.quality-.6)/.4;
   const a=v.direction_deg*Math.PI/180,k=v.speed_kmh/6/111.2*Number(motionScale.value),dy=k*Math.cos(a),dx=k*Math.sin(a)/Math.cos(v.lat*Math.PI/180),end=[v.lat+dy,v.lon+dx];
   const line=L.polyline([[v.lat,v.lon],end],{color,opacity,weight:2}).addTo(motionLayer);
   for(const sign of [-1,1]){const h=a+Math.PI+sign*.5;L.polyline([end,[end[0]+k*.3*Math.cos(h),end[1]+k*.3*Math.sin(h)/Math.cos(v.lat*Math.PI/180)]],{color,opacity,weight:2,interactive:false}).addTo(motionLayer);}
   line.bindTooltip(v.speed_kmh.toFixed(1)+' km/h｜'+v.direction_deg.toFixed(0)+'°｜IR 紋理移動');count++;
  }
  motionMsg.textContent=(j.verified===true?'內嵌時間確認':'官方 XML 前後一致，影像時間未獨立確認（實驗）')+'｜顯示向量 '+count+' / '+j.vectors.filter(irVector).length+'｜箭頭為10分鐘位移 × '+motionScale.value+'｜非已驗證雲層風場';
 }catch(e){if(seq===motionSeq)motionMsg.textContent=e.message+'；不顯示推測向量';}
}
motionCheck.addEventListener('change',refreshMotion);map.on('zoomend moveend',()=>{if(motionCheck.checked)refreshMotion();});setInterval(()=>{if(motionCheck.checked)refreshMotion();},60000);

function render(){cwaHealth.textContent=cwaHealthLabel(fusionStations,Date.now());layer.clearLayers();if(!data){latest=[];heat([]);refreshCwaCompare();return;}let count=0;const samples=[];latest=samples;const now=Date.parse(date.value+'+08:00');if(!Number.isFinite(now)){heat([]);statusEl.textContent='請選擇有效時間';return;}for(let i=0;i<localCount;i++){const d=data[i], events=d.daily?.[period.value]||[];const event=events.find(t=>typeof t==='string'&&t.slice(0,10)===daySelect.value);if(!event)continue;const ms=Date.parse(event+'+08:00');if(!Number.isFinite(ms)||ms<forecastBounds().min||ms>forecastBounds().max)continue;const historical=ms<Date.now()-60000;const times=d.hourly?.time||[];let k=-1,best=Infinity;times.forEach((t,j)=>{const diff=Math.abs(Date.parse(t+'+08:00')-ms);if(diff<best){best=diff;k=j;}});if(k<0||best>3600000)continue;const v=fields.map(f=>d.hourly[f]?.[k]);if(!v.every(Number.isFinite)||[v[0],v[1],v[2],v[5]].some(x=>x<0||x>100)||v[3]<0||v[4]<0)continue;const [lat,lon]=points[i];const az=azimuth(lat,event,period.value),block=screen(lat,lon,ms,az);const factor=1-(block??0)*shade.value/100,baseline=Math.round(score(v)*factor);const current=Date.now();const modelIndex=times.reduce((b,t,j)=>Math.abs(Date.parse(t+'+08:00')-current)<Math.abs(Date.parse(times[b]+'+08:00')-current)?j:b,0);const modelTime=Date.parse(times[modelIndex]+'+08:00');const comparisonFusion=fuseHumidity(lat,lon,ms,current,v,!historical?fusionStations:[],Math.abs(modelTime-current)<=3600000?d.hourly.relative_humidity_2m?.[modelIndex]:null);const fusion=fusionToggle.checked?comparisonFusion:{v:v.slice(),weight:0,count:0,distance:null,bias:0};const after=Math.round(score(comparisonFusion.v)*factor),s=fusionToggle.checked?after:baseline;samples.push({lat,lon,s,event,v,az,block,index:i,baseline,fusion,after,comparisonFusion,baselineRaw:rawScore(v)*factor,afterRaw:rawScore(comparisonFusion.v)*factor});/* L.circleMarker([lat,lon],{radius:9,stroke:false,fillOpacity:0}).bindPopup('潛勢指數：'+s+' / 100（非機率）<br>太陽方位：'+az.toFixed(1)+'°<br>遠方雲遮蔽代理值：'+(block===null?'無資料':Math.round(block*100)+'%')+'<br>日出／日落：'+event.replace('T',' ')+'<br>低／中／高雲：'+v.slice(0,3).join(' / ')+' %<br>能見度：'+(v[3]/1000).toFixed(1)+' km<br>降水：'+v[4]+' mm<br>濕度：'+v[5]+' %').addTo(layer); */count++;}heat(samples);refreshCwaCompare();if(selected)inspect(selected);statusEl.textContent=(period.value==='sunrise'?'晨間':'黃昏')+(samples.length?(samples.every(p=>Date.parse(p.event+'+08:00')<Date.now()-60000)?'｜歷史氣象回顧（非事前預報）':samples.every(p=>Date.parse(p.event+'+08:00')>=Date.now()-60000)?'｜晨昏預報':'｜部分晨昏事件已發生'):'｜所選日期無資料')+'｜有效取樣 '+count+'/'+localCount+' 點｜資料取得：'+new Date(fetched).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'｜預測目標：'+(samples.length?[...new Set(samples.map(p=>p.event.replace('T',' ')))].sort().filter((t,i,a)=>i===0||i===a.length-1).join(' ～ '):'無資料')+'（晨昏預測，非查詢時刻實況）｜火燒雲指數｜CWA 融合 '+samples.filter(p=>p.fusion.weight>0).length+'/'+count+' 點'+(count?'':'｜此時段無可用資料');}
function photoWindow(p,mode){
 const center=Date.parse(p.event+'+08:00'),start=center-(mode==='sunrise'?45:30)*60000,end=center+(mode==='sunrise'?20:45)*60000;
 const h=data[p.index].hourly,ts=h.time.map(t=>Date.parse(t+'+08:00')),rows=[],now=Date.now();
 for(let t=start;t<=end;t=Math.min(t+600000,end)){
  const b=ts.findIndex(x=>x>=t),a=b>=0&&ts[b]===t?b:b-1;
  if(a>=0&&b>=0&&ts[b]-ts[a]<=3600000){
   const f=a===b?0:(t-ts[a])/(ts[b]-ts[a]);
   const v=fields.map(key=>{const x=h[key]?.[a],y=h[key]?.[b];return Number.isFinite(x)&&Number.isFinite(y)?(key==='precipitation'?y:x+(y-x)*f):NaN;});
   if(v.every(Number.isFinite)&&[v[0],v[1],v[2],v[5]].every(x=>x>=0&&x<=100)&&v[3]>=0&&v[4]>=0){
    const pos=solarPositionNow(p.lat,p.lon,new Date(t)),block=screen(p.lat,p.lon,t,pos.az);
    const mi=ts.reduce((best,x,i)=>Math.abs(x-now)<Math.abs(ts[best]-now)?i:best,0);
    const fusion=fuseHumidity(p.lat,p.lon,t,now,v,fusionToggle.checked&&t>=now-60000?fusionStations:[],Math.abs(ts[mi]-now)<=3600000?h.relative_humidity_2m?.[mi]:null);
    rows.push({t,s:Math.round(score(fusion.v)*(1-(block??0)*shade.value/100))});
   }
  }
  if(t===end)break;
 }
 const fmt=t=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit'});
 if(!rows.length)return '<p>動態攝影時間窗：'+fmt(start)+'–'+fmt(end)+'｜氣象資料不足</p>';
 const peak=Math.max(...rows.map(x=>x.s)),best=rows.filter(x=>x.s===peak);
 return '<p><b>動態攝影時間窗：</b>'+fmt(start)+'–'+fmt(end)+'（台灣時間）<br><b>最高預測指數：</b>'+peak+' / 100｜最佳候選 '+best.map(x=>fmt(x.t)).join('、')+'</p><p>'+rows.map(x=>fmt(x.t)+'：'+x.s).join('｜')+'</p><small>每10分鐘取樣，含結束點；逐小時氣象插值，降水採對應小時值，遠方雲採最近小時。最近網格估計，非實測或原生10分鐘預報；主熱力圖仍為日出／日落指數。</small>';
}
function inspect(ll){
 selected=ll;rays.clearLayers();refreshIR();if(cwaCompare.open)comparePoint(ll);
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
const fusionInfo='<p><b>V4.9 最近網格：</b>原始 '+p.baseline+' → 融合 '+p.s+'｜CWA '+p.fusion.count+' 站｜修正權重 '+(p.fusion.weight*100).toFixed(1)+'%｜濕度 '+p.v[5].toFixed(1)+' → '+p.fusion.v[5].toFixed(1)+'%（實驗）</p>';const extra=fusionInfo+'<p><b>CWA 開關比較（最近網格）：</b>'+p.baseline+' → '+p.after+'｜差值 '+(p.after-p.baseline)+'｜濕度修正 '+(p.comparisonFusion.v[5]-p.v[5]).toFixed(2)+' 百分點｜'+p.comparisonFusion.count+' 站</p>'+'<p><b>火燒雲預測指數：</b>'+index+' / 100｜'+grade+'</p><p><b>攝影建議：</b>'+advice+'</p><p><b>'+ (period.value==='sunset'?'日落':'日出')+'完整度指數：</b>'+ (sunClear===null?'無資料':sunClear+' / 100')+'。</p><p><b>天氣概況：</b>'+weather+'｜氣溫 '+val('temperature_2m','°C')+'｜風速 '+val('wind_speed_10m',' km/h')+'｜降雨機率 '+val('precipitation_probability','%')+'<br>低／中／高雲 '+p.v.slice(0,3).join(' / ')+'%｜能見度 '+(p.v[3]/1000).toFixed(1)+' km｜降水 '+p.v[4]+' mm｜濕度 '+p.v[5]+'%</p>';
const bars=values.map((v,i)=>'<div style="margin:8px 0">'+[50,100,150,300][i]+' km：'+(v===null?'無資料':Math.round(v*100)+'%')+'<div style="background:#8883;height:10px;border-radius:5px"><div style="background:#e65a45;height:10px;border-radius:5px;width:'+((v??0)*100)+'%"></div></div></div>').join('');
 analysis.innerHTML=heading+'<p>日出：'+fmt(d.sunrise[idx])+'<br>日落：'+fmt(d.sunset[idx])+'<br>太陽方位：'+az.toFixed(1)+'°（正北 0°）<br>遠方雲遮蔽代理值：'+(block===null?'無資料':Math.round(block*100)+'%')+'</p>'+photoWindow(p,period.value)+extra+bars+'<p>分析簡述：'+(block===null?'遠方雲資料不足。':block>.65?'太陽方向低中雲偏多，可能阻礙照明。':block>.35?'太陽方向有部分雲層，可能影響照明。':'太陽方向雲遮蔽代理值偏低。')+' 日出日落採最近氣象取樣點，時間為台灣 UTC+8；遮蔽為近似分析。</p>';
 L.popup({maxWidth:320,minWidth:210,maxHeight:Math.max(100,Math.min(320,map.getSize().y-100)),autoPan:true}).setLatLng(ll).setContent('<div style="font-size:12px;line-height:1.55;color:#253142;overflow-wrap:anywhere"><b style="font-size:14px;color:#b92323">火燒雲預測指數：'+index+' / 100｜'+grade+'</b><br>日出：'+fmt(d.sunrise[idx])+'<br>日落：'+fmt(d.sunset[idx])+'<br>太陽方位：'+az.toFixed(1)+'°<br><b>'+(period.value==='sunset'?'日落':'日出')+'完整度指數：</b>'+(sunClear===null?'無資料':sunClear+' / 100')+'<hr style="border:0;border-top:1px solid #ddd;margin:7px 0"><b>天氣概況：</b>'+weather+'｜'+val('temperature_2m','°C')+'<br>風速：'+val('wind_speed_10m',' km/h')+'｜降雨機率：'+val('precipitation_probability','%')+'<br>低／中／高雲：'+p.v.slice(0,3).join(' / ')+'%<br>能見度：'+(p.v[3]/1000).toFixed(1)+' km｜濕度：'+p.v[5]+'%<br>降水：'+p.v[4]+' mm<hr style="border:0;border-top:1px solid #ddd;margin:7px 0"><b>攝影建議：</b>'+advice+'<br><span style="color:#666;font-size:11px">完整遮蔽分析見地圖下方</span></div>').openOn(map);
}



const validationPanel=document.createElement('details');
validationPanel.innerHTML='<summary>V4.9.3.6 衛星位移準確度（實驗）</summary><p>與靜止基準比較；非火燒雲命中率。只統計三向量加權模型。</p><button type="button">更新驗證紀錄</button><div role="status"></div>';
motionPanel.after(validationPanel);
async function refreshValidation(){
 const out=validationPanel.querySelector('[role=status]');out.textContent='讀取驗證紀錄…';
 try{const r=await fetch('./satellite/motion/validation.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('尚無已發布驗證紀錄');
 const j=await r.json();const rows=(Array.isArray(j.samples)?j.samples:[]).filter(v=>v.model==='weighted3_v1'&&[v.seconds,v.persistence_mae,v.advection_mae,v.coverage].every(Number.isFinite)&&v.seconds>=300&&v.seconds<=4500&&v.coverage>0&&v.coverage<=1);
 out.textContent='有效驗證 '+rows.length+' 筆｜融合權重 0%';
 for(const [label,min,max] of [['5–20分',300,1200],['20–40分',1200,2400],['40–75分',2400,4501]]){
 const a=rows.filter(v=>v.seconds>=min&&v.seconds<max);const p=a.reduce((s,v)=>s+v.persistence_mae,0),m=a.reduce((s,v)=>s+v.advection_mae,0);
 const line=document.createElement('p');line.textContent=label+'：'+a.length+'筆'+(a.length?'｜平均 MAE '+(p/a.length).toFixed(2)+' → '+(m/a.length).toFixed(2)+'｜改善 '+(p>0?((1-m/p)*100).toFixed(1)+'%':'不適用')+'｜平均覆蓋 '+(100*a.reduce((s,v)=>s+v.coverage,0)/a.length).toFixed(1)+'%':'｜資料不足');out.append(line);}
 if(rows.length){const v=rows[rows.length-1];const line=document.createElement('p');line.textContent='最近觀測：'+v.target+'｜時間品質 '+v.time_quality;out.append(line);}
 }catch(e){out.textContent=e.message+'；不顯示模擬數據';}
}
validationPanel.querySelector('button').onclick=refreshValidation;validationPanel.addEventListener('toggle',()=>{if(validationPanel.open)refreshValidation();});

const qualityPanel=document.createElement('details');
qualityPanel.innerHTML='<summary>V4.9.3.11 衛星歷史品質與可信度（實驗）</summary><p>15／30／60分鐘各容許±5分鐘；至少30筆、7個台灣日期、覆蓋20%。可信指標採每日分組 Hoeffding 下界（假設不同日期獨立），不是火燒雲機率。</p><button type="button">更新品質報告</button><div role="status"></div>';
validationPanel.after(qualityPanel);
async function refreshQuality(){
 const out=qualityPanel.querySelector('[role=status]');out.textContent='讀取品質報告…';
 try{
 const res=await fetch('./satellite/motion/quality.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!res.ok)throw Error('品質報告尚未發布');
 const j=await res.json();if(!['V4.9.3.9','V4.9.3.11'].includes(j.version)||!Array.isArray(j.groups))throw Error('報告版本不符');
 out.textContent='衛星融合權重 0%｜'+(j.prospective_only?'預先封存驗證':'舊版回溯驗證');
 const a=j.acquisition,b=j.resources;const info=document.createElement('p');info.textContent=(a?'最近取得延遲 '+(a.latest_delay_seconds/60).toFixed(1)+'分｜首次取得延遲中位數 '+(a.median_first_seen_seconds/60).toFixed(1)+'分｜'+a.samples.length+'筆':'尚無延遲統計')+(b?'｜每日封存 '+(b.budget?.payload_bytes??0)+' / '+b.daily_payload_limit+' Bytes｜排程 '+b.scheduled_runs_per_day+'次/日｜帳號剩餘額度未知':'');out.append(info);
 for(const g of j.groups){
 const p=document.createElement('p'),pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'資料不足';
 p.textContent=g.lead_minutes+'分鐘｜'+g.count+'筆／'+g.days+'日｜平均改善 '+pct(g.mean_skill)+'｜優於靜止 '+pct(g.win_rate)+'｜可信下界 '+pct(g.confidence_lower)+'｜'+(!g.calibration_ready?'樣本不足':g.degraded?'退化警示':'未觸發退化警示');out.append(p);
 const rows=g.trend.filter(x=>Number.isFinite(x.skill));if(!rows.length)continue;
 const cv=document.createElement('canvas');cv.width=320;cv.height=100;cv.style.cssText='width:100%;max-width:480px';cv.setAttribute('aria-label',g.lead_minutes+'分鐘歷史改善率趨勢');out.append(cv);
 const ctx=cv.getContext('2d'),lo=Math.min(-.1,...rows.map(x=>x.skill)),hi=Math.max(.1,...rows.map(x=>x.skill)),y=x=>85-70*(x-lo)/(hi-lo);
 ctx.strokeStyle='#94a3b8';ctx.beginPath();ctx.moveTo(10,y(0));ctx.lineTo(310,y(0));ctx.stroke();ctx.strokeStyle='#38bdf8';ctx.fillStyle='#38bdf8';ctx.beginPath();rows.forEach((r,i)=>{const x=10+300*i/Math.max(1,rows.length-1);if(i)ctx.lineTo(x,y(r.skill));else ctx.moveTo(x,y(r.skill));});ctx.stroke();rows.forEach((r,i)=>{ctx.beginPath();ctx.arc(10+300*i/Math.max(1,rows.length-1),y(r.skill),2,0,Math.PI*2);ctx.fill();});ctx.fillStyle='#94a3b8';ctx.fillText('0%',0,y(0)-3);
 }
 }catch(e){out.textContent=e.message;}
}
const solarPanel=document.createElement('details');solarPanel.innerHTML='<summary>V4.9.3.13 天文與攝影黃金時段地圖</summary><div role="status">展開讀取時間表</div><div class="solar-map" style="height:280px"></div>';qualityPanel.after(solarPanel);
function solarPositionNow(lat,lon,now=new Date()){
 const local=new Date(now.getTime()+8*3600000),year=local.getUTCFullYear(),n=(Date.UTC(year,local.getUTCMonth(),local.getUTCDate())-Date.UTC(year,0,1))/86400000;
 const g=2*Math.PI*n/((year%4===0&&(year%100!==0||year%400===0))?366:365),eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g)),dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
 const h=((local.getUTCHours()*60+local.getUTCMinutes()+local.getUTCSeconds()/60+eq+4*lon-480)/4-180)*Math.PI/180,p=lat*Math.PI/180;
 return {alt:Math.asin(Math.max(-1,Math.min(1,Math.sin(p)*Math.sin(dec)+Math.cos(p)*Math.cos(dec)*Math.cos(h))))*180/Math.PI,az:(Math.atan2(Math.sin(h),Math.cos(h)*Math.sin(p)-Math.tan(dec)*Math.cos(p))*180/Math.PI+180)%360};
}
// V4.9.3.14 independent experimental physical diagnostics.
function lightRayHeight(height,alt,km){
 const R=6371000,d=km*1000/R,a=alt*Math.PI/180,den=Math.cos(d)-Math.tan(a)*Math.sin(d);
 return den>0?(R+height)/den-R:null;
}
function lightDemAt(dem,lat,lon){
 if(!dem)return null;
 const x=Math.round((lon-dem.west)/dem.step),y=Math.round((dem.north-lat)/dem.step);
 if(x<0||y<0||x>=dem.width||y>=dem.height)return null;
 const v=dem.elevation[y*dem.width+x];return Number.isFinite(v)&&v>=-12000&&v<=9000?Math.max(0,v):null;
}
function lightTerrain(dem,lat,lon,alt,height){
 if(alt.alt<0&&(6371000+height)*Math.cos(alt.alt*Math.PI/180)<6371000)return {state:'earth_shadow',count:0};
 if(!dem)return {state:'unknown',count:0};
 let count=0,missing=0;
 for(let km=1;km<=300;km+=1){
  const [y,x]=irDestination(lat,lon,alt.az,km),h=lightRayHeight(height,alt.alt,km),z=lightDemAt(dem,y,x);
  if(h===null||h<0)return {state:'blocked',count,km};
  if(z===null){missing++;continue;}count++;
  if(z>h)return {state:'blocked',count,km};
 }
 return {state:missing?'unknown':'sampled_clear',count};
}
function lightLowAt(lat,lon,ms){
 let sum=0,w=0;
 for(let j=0;j<points.length;j++){
  const [y,x]=points[j],d=Math.hypot(lat-y,(lon-x)*.91);if(d>.65)continue;
  const h=data?.[j]?.hourly;if(!h)continue;
  let k=-1,best=1800001;h.time.forEach((t,i)=>{const e=Math.abs(Date.parse(t+'+08:00')-ms);if(e<best){best=e;k=i;}});
  const v=h.cloud_cover_low?.[k];if(best>1800000||!Number.isFinite(v)||v<0||v>100)continue;
  const q=1/(.03+d*d);sum+=q*v;w+=q;
 }
 return w?sum/w:null;
}
const lightPanel=document.createElement('details');lightPanel.innerHTML='<summary>V4.9.3.14.1 太陽光路與地形（實驗）</summary><button type="button">更新獨立分析圖層</button><div role="status">不影響正式預測；展開後更新。</div>';solarPanel.after(lightPanel);
const lightLayer=L.layerGroup();let lightDem=null,lightBusy=false;
let demLoading=null;
async function ensureLightDem(){
 if(lightDem)return lightDem;
 if(!demLoading)demLoading=(async()=>{  if(!lightDem){try{const r=await fetch('./terrain/dem.json',{signal:AbortSignal.timeout(5000)});if(r.ok){const j=await r.json();if(j.encoding==='gzip-int16le-base64'&&Number.isInteger(j.width)&&Number.isInteger(j.height)&&j.width*j.height<=1000000&&j.payload.length<3000000){const bytes=Uint8Array.from(atob(j.payload),x=>x.charCodeAt(0));const raw=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();if(raw.byteLength!==j.width*j.height*2)throw Error('DEM size');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');if(hash!==j.sha256)throw Error('DEM hash');const view=new DataView(raw);j.elevation=Array.from({length:j.width*j.height},(_,i)=>view.getInt16(i*2,true));}if(j.source&&Number.isFinite(j.west)&&Number.isFinite(j.north)&&j.step>0&&j.step<=.02&&Number.isInteger(j.width)&&Number.isInteger(j.height)&&j.width>0&&j.height>0&&j.width*j.height<=1000000&&Array.isArray(j.elevation)&&j.elevation.length===j.width*j.height)lightDem=j;}}catch{}}
 return lightDem;})().finally(()=>{demLoading=null;});
 return demLoading;
}
async function refreshLight(){
 if(lightBusy||!lightPanel.open)return;lightBusy=true;
 const out=lightPanel.querySelector('[role=status]');
 try{
  await ensureLightDem();
  lightLayer.clearLayers();if(!map.hasLayer(lightLayer))lightLayer.addTo(map);
  const ms=targetTime();if(!Number.isFinite(ms))throw Error('所選日期尚無晨昏資料');
  out.textContent='選定時間的太陽位置｜約3公里顯示網格，非氣象原生解析度｜DEM '+(lightDem?lightDem.source:'未提供，地形未知')+'｜地面遮蔽圖：紅=地形遮蔽、深藍=地球陰影、黃=取樣未遮蔽、灰=未知｜雲層高度為假設，不是實測';
  // Canvas-free bounded grid, independent of official score.
  for(let y=21.9;y<=26.4;y+=.027)for(let x=118.2;x<=122.1;x+=.03){
   const p=solarPositionNow(y,x,new Date(ms));
   if(Math.abs(p.alt)>18)continue;
   // Only show grid close to existing Taiwan sampling locations.
   if(!points.slice(0,localCount).some(([a,b])=>Math.hypot(y-a,x-b)<.18))continue;
   const ground=lightDemAt(lightDem,y,x);const t=ground===null?{state:'unknown'}:lightTerrain(lightDem,y,x,p,ground+2);const color=t.state==='earth_shadow'?'#334155':t.state==='blocked'?'#dc2626':t.state==='sampled_clear'?'#eab308':'#94a3b8';L.circleMarker([y,x],{radius:2,stroke:false,fillColor:color,fillOpacity:.65,interactive:false}).addTo(lightLayer);
  }
  if(!lightPanel.open){map.removeLayer(lightLayer);return;}
  if(!selected)return;
  const {lat,lng:lon}=selected,p=solarPositionNow(lat,lon,new Date(ms)),ground=lightDemAt(lightDem,lat,lon);
  const line=document.createElement('p');line.textContent='選點太陽高度 '+p.alt.toFixed(2)+'°｜方位 '+p.az.toFixed(2)+'°｜地面高程 '+(ground===null?'未知':ground+'m');out.append(line);
  for(const height of [3000,8000]){
   const t=lightTerrain(lightDem,lat,lon,p,height),row=document.createElement('p');row.textContent='假設雲高 '+height/1000+'km｜地形 '+t.state+'｜有效地形取樣 '+t.count+'/300';out.append(row);
   for(const km of [50,100,150,300]){
    const [y,x]=irDestination(lat,lon,p.az,km),h=lightRayHeight(height,p.alt,km),low=lightLowAt(y,x,ms),node=document.createElement('div');
    node.textContent=km+'km｜光路海拔 '+(h===null?'未知':Math.round(h)+'m')+'｜低雲量 '+(low===null?'未知':low.toFixed(0)+'%')+'｜'+(h===null?'未知':h<0?'地球遮光':h<=2000?'可能穿越假設低雲層':'高於假設2km低雲上界');
    out.append(node);L.circleMarker([y,x],{radius:5,color:'#f59e0b',fillOpacity:.6}).bindTooltip(node.textContent).addTo(lightLayer);
   }
  }
  L.polyline([[lat,lon],irDestination(lat,lon,p.az,300)],{color:'#f59e0b',dashArray:'4 6'}).addTo(lightLayer);
 }catch(e){out.textContent=e.message;}finally{lightBusy=false;}
}
lightPanel.querySelector('button').onclick=refreshLight;
lightPanel.addEventListener('toggle',()=>{if(lightPanel.open)refreshLight();else map.removeLayer(lightLayer);});
map.on('click',()=>{if(lightPanel.open)refreshLight();});
// V4.9.4 shadow-mode fusion: never writes official samples or score.
function comparisonBlend(rows){
 const valid=rows.filter(r=>Number.isFinite(r.age)&&r.age>=0&&r.age<24&&Number.isFinite(r.distance)&&r.distance>=0&&r.distance<=35&&Array.isArray(r.v)&&r.v.length===6&&r.v.every(Number.isFinite)&&r.v.slice(0,4).every(x=>x>=0&&x<=100)&&r.v[4]>=-80&&r.v[4]<=60&&r.v[5]>=0);
 const weights=valid.map(r=>(1-r.age/24)/(1+r.distance/15)/(1+Math.max(0,r.lead||0)/48));
 const total=weights.reduce((a,b)=>a+b,0);
 return {mode:valid.length===2?'dual':valid.length?'single':'unavailable',weights:valid.map((r,i)=>({name:r.name,weight:weights[i]/total})),v:total?valid[0].v.map((_,k)=>valid.reduce((a,r,i)=>a+r.v[k]*weights[i],0)/total):null,spread:valid.length===2?valid[0].v.map((x,k)=>Math.abs(x-valid[1].v[k])):null};
}
function shadowHumidity(rows,stations,loc,ms,now){
 const lead=(ms-now)/3600000;if(lead<0||lead>=3)return {bias:0,weight:0,count:0};
 const pairs=[];
 for(const s of stations){
 const t=Date.parse(s.observed_at),age=(now-t)/3600000,d=111.2*Math.hypot(s.lat-loc.lat,(s.lon-loc.lng)*Math.cos(loc.lat*Math.PI/180));
 if(!Number.isFinite(age)||age<0||age>=3||!Number.isFinite(d)||d>=15||!Number.isFinite(s.humidity_pct)||s.humidity_pct<0||s.humidity_pct>100)continue;
 const model=comparisonBlend(rows.map(r=>{const h=r.hourly;let k=-1,best=1800001;h.time.forEach((x,i)=>{const e=Math.abs(Date.parse(x+'+08:00')-t);if(e<best){best=e;k=i;}});return {...r,v:k<0?[]:r.keys.map(f=>h[f]?.[k])};}));
 if(!model.v)continue;
 pairs.push({d,w:(1-d/15)*(1-age/3),bias:Math.max(-20,Math.min(20,s.humidity_pct-model.v[3]))});
 }
 const p=pairs.sort((a,b)=>a.d-b.d).slice(0,3),sum=p.reduce((a,b)=>a+b.w,0);
 return {count:p.length,weight:sum?.2*(1-lead/3)*Math.max(...p.map(x=>x.w)):0,bias:sum?p.reduce((a,b)=>a+b.w*b.bias,0)/sum:0};
}
function shadowTerrain(v,ground,rows,weights,states){
 if(!v)return null;const out=v.slice();
 const valid=weights.map(w=>({w:w.weight,z:rows.find(r=>r.name===w.name)?.elevation}));
 if(ground!==null&&valid.every(x=>Number.isFinite(x.z)))out[4]=Math.max(-80,Math.min(60,out[4]-.0065*(ground-valid.reduce((a,b)=>a+b.w*b.z,0))));
 return {v:out,litCloud:states.length===2&&states.every(s=>s==='blocked'||s==='earth_shadow'||s==='sampled_clear')?(out[1]*(states[0]==='sampled_clear'?1:0)+out[2]*(states[1]==='sampled_clear'?1:0)):null};
}
function shadowTexture(sectors,quality,lead){
 const g=quality?.groups?.find(x=>x.lead_minutes===lead);
 const valid=sectors.filter(x=>x.count>=4&&Number.isFinite(x.mean));
 return {mean:valid.length>=2?valid.reduce((a,b)=>a+b.mean,0)/valid.length:null,coverage:valid.length/4,weight:0,validated:!!(quality?.prospective_only&&g?.calibration_ready&&g.confidence_lower>.5&&!g.degraded)};
}
const multiPanel=document.createElement('details');multiPanel.innerHTML='<summary>V4.9.4 多來源動態融合（實驗）</summary><button type="button">更新選點比較</button><div role="status">選擇地圖位置後更新；正式權重不變。</div>';lightPanel.after(multiPanel);
let multiBusy=false,multiPending=false;
async function refreshMulti(){
 if(!multiPanel.open)return;if(multiBusy){multiPending=true;return;}multiBusy=true;const out=multiPanel.querySelector('[role=status]');
 const get=async n=>{try{const r=await fetch(n,{signal:AbortSignal.timeout(8000)});return r.ok?await r.json():null;}catch{return null;}};
 try{
 const [j,q,b]=await Promise.all([get('./weather/comparison.json'),get('./satellite/motion/quality.json'),get('./weather/quota-status.json'),ensureLightDem()]);
 const now=Date.now(),ms=targetTime(),loc=selected||{lat:24.15,lng:120.67},rows=[];
 if(!Number.isFinite(ms)){out.textContent='尚無所選日期的晨昏預報，請先取得氣象預報。';return;}
 const keys=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','relative_humidity_2m','temperature_2m','precipitation'];
 if(j&&Array.isArray(j.points))for(const name of ['gfs_seamless','ecmwf_ifs025']){
 const m=j.models?.[name];if(!m||!Number.isFinite(m.fetched)||ms<m.fetched)continue;
 let idx=-1,dist=Infinity;j.points.forEach(([y,x],i)=>{const d=111.2*Math.hypot(y-loc.lat,(x-loc.lng)*Math.cos(loc.lat*Math.PI/180));if(d<dist){idx=i;dist=d;}});
 const rec=m.records?.[idx],h=rec?.hourly;if(!Array.isArray(h?.time)||!Number.isFinite(rec.latitude)||!Number.isFinite(rec.longitude))continue;
 dist=111.2*Math.hypot(rec.latitude-loc.lat,(rec.longitude-loc.lng)*Math.cos(loc.lat*Math.PI/180));
 let k=-1,best=1800001;h.time.forEach((t,i)=>{const d=Math.abs(Date.parse(t+'+08:00')-ms);if(d<best){best=d;k=i;}});if(best>1800000)continue;
 rows.push({name,age:(now-m.fetched)/3600000,lead:(ms-m.fetched)/3600000,distance:dist,v:keys.map(f=>h[f]?.[k]),elevation:rec.elevation,hourly:h,keys});
 }
 const result=comparisonBlend(rows);out.textContent='實驗模式｜'+result.mode+'｜選點 '+loc.lat.toFixed(3)+','+loc.lng.toFixed(3)+'｜正式預測權重不變';
 const add=s=>{const p=document.createElement('p');p.textContent=s;out.append(p);};
 for(const w of result.weights)add(w.name+' 實驗模式權重 '+(100*w.weight).toFixed(1)+'%');
 if(result.v)add('低/中/高雲、濕度、溫度、降水：'+result.v.map(x=>x.toFixed(1)).join(' / '));
 if(result.spread)add('模式絕對差異：'+result.spread.map(x=>x.toFixed(1)).join(' / '));
 const ground=lightDemAt(lightDem,loc.lat,loc.lng);
 for(const r of rows)if(ground!==null&&Number.isFinite(r.elevation))add(r.name+' 假設溫度海拔修正 '+(-.0065*(ground-r.elevation)).toFixed(2)+'°C（不介入雲量）');
 const rh=shadowHumidity(rows,fusionStations,loc,ms,now);
 const sun=solarPositionNow(loc.lat,loc.lng,new Date(ms)),states=[3000,8000].map(h=>ground===null?'unknown':lightTerrain(lightDem,loc.lat,loc.lng,sun,h).state);
 const corrected=shadowTerrain(result.v,ground,rows,result.weights,states);
 if(corrected){corrected.v[3]=Math.max(0,Math.min(100,corrected.v[3]+rh.weight*rh.bias));add('實驗修正後低/中/高雲、濕度、氣溫、降水：'+corrected.v.map(x=>x.toFixed(1)).join(' / '));add('假設中高雲幾何受光量合計（非機率）：'+(corrected.litCloud??'未知'));}
 add('CWA '+(ms<now||ms-now>=10800000?'超出即時修正時效｜':!fusionStations.length?'無測站資料｜':'')+'時間對齊測站 '+rh.count+'｜濕度偏差修正 '+(rh.weight*rh.bias).toFixed(2)+'百分點');
 try{
 const [m,j,png]=await Promise.all([get('./satellite/motion/current.json'),get('./satellite/motion/vectors.json'),fetch('./satellite/motion/current.png',{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error();return r.blob();})]);
 const obs=Date.parse(m?.observation_at),lead=(ms-obs)/60000;
 if(!Number.isFinite(obs)||now-obs<0||now-obs>3600000)throw Error('衛星觀測缺失或過期');
 if(ms<now||![15,30,60].some(x=>Math.abs(x-lead)<=5))throw Error('選定時間不在衛星15/30/60分鐘預測範圍');
 if(m.observation_at!==j?.observation_at||j.algorithm!=='structure_tensor_v1'||!['metadata_bracketed','embedded_confirmed'].includes(m.time_quality))throw Error();
 const bm=await createImageBitmap(png),cv=document.createElement('canvas');cv.width=650;cv.height=450;if(bm.width!==650||bm.height!==450){bm.close();throw Error();}
 const cx=cv.getContext('2d');cx.drawImage(bm,0,0);bm.close();const rgba=cx.getImageData(0,0,650,450).data,gray=Uint8Array.from({length:292500},(_,i)=>rgba[i*4]);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',gray)),x=>x.toString(16).padStart(2,'0')).join('');if(hash!==m.frame_sha256)throw Error();
 const nominal=[15,30,60].find(x=>Math.abs(x-lead)<=5),tex=shadowTexture(irSector(gray,j.vectors.filter(irVector),loc.lat,loc.lng,sun.az,lead),q,nominal);
 add('衛星實驗特徵：灰階 '+(tex.mean?.toFixed(1)??'不足')+'｜方向覆蓋 '+Math.round(tex.coverage*100)+'%｜數值權重0%，非雲量');
 }catch(e){add('衛星短期特徵不可用，降級為數值模式：'+(e.message||'完整性檢查未通過'));}
 add('DEM '+(ground===null?'地形資料不可用或超出範圍':'高程 '+ground+'m')+'｜衛星正式權重 0%；驗證樣本 '+(q?.groups||[]).map(g=>g.lead_minutes+'分:'+g.count).join(' / '));
 add('API 估計用量 '+(b?.estimated_openmeteo_units??'未知')+' / '+(b?.estimated_daily_budget??8000)+'；帳號實際用量未知');
 }catch(e){out.textContent='比較資料不可用：'+e.message;}finally{multiBusy=false;if(multiPending){multiPending=false;refreshMulti();}}
}
multiPanel.querySelector('button').onclick=refreshMulti;multiPanel.addEventListener('toggle',refreshMulti);map.on('click',()=>queueMicrotask(refreshMulti));date.addEventListener('change',refreshMulti);period.addEventListener('change',refreshMulti);
let solarMap=null,solarMarkers=null,solarTimer=null;
solarPanel.addEventListener('toggle',async()=>{clearInterval(solarTimer);if(!solarPanel.open)return;const out=solarPanel.querySelector('[role=status]');try{const get=async n=>{const r=await fetch('./satellite/motion/'+n,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('時間表尚未發布');return r.json();};const j=await get('solar-plan.json');if(!solarPanel.open)return;out.textContent='天文近似值｜UTC+8｜延遲緩衝 '+(j.delay_buffer_minutes??0)+'分｜黃金時段太陽高度 −4° 至 +6°';const fmt=s=>new Date(s).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false});if(!solarMap){solarMap=L.map(solarPanel.querySelector('.solar-map')).setView([24,120],6);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(solarMap);solarMarkers=L.layerGroup().addTo(solarMap);}solarMap.invalidateSize();solarMarkers.clearLayers();const live=[];for(const day of [j.today,j.tomorrow]){const p=document.createElement('p');p.textContent=day.date+'｜'+day.windows.map(w=>(w.event==='sunrise'?'晨':'昏')+' '+fmt(w.start)+'–'+fmt(w.end)).join('｜');out.append(p);for(const [name,s] of Object.entries(day.sites)){if(!Number.isFinite(s.lat)||!s.golden_morning_start)continue;const line=document.createElement('div');const desc=name+'｜天文/航海/民用曙光 '+[s.astronomical_dawn,s.nautical_dawn,s.civil_dawn].map(fmt).join('/')+'｜日出 '+fmt(s.sunrise)+'｜晨金 '+fmt(s.golden_morning_start)+'–'+fmt(s.golden_morning_end)+'｜昏金 '+fmt(s.golden_evening_start)+'–'+fmt(s.golden_evening_end)+'｜日落 '+fmt(s.sunset)+'｜民用/航海/天文暮光 '+[s.civil_dusk,s.nautical_dusk,s.astronomical_dusk].map(fmt).join('/');line.textContent=desc;out.append(line);if(day===j.today){const marker=L.circleMarker([s.lat,s.lon],{radius:7}).addTo(solarMarkers);live.push({marker,s,desc});}}}const tick=()=>{for(const {marker,s,desc} of live){const pos=solarPositionNow(s.lat,s.lon),node=document.createElement('div');node.textContent=desc+'｜即時高度 '+pos.alt.toFixed(1)+'° 方位 '+pos.az.toFixed(1)+'°';marker.setStyle({color:pos.alt>=-4&&pos.alt<=6?'#f59e0b':'#64748b'});marker.bindPopup(node);}};tick();solarTimer=setInterval(tick,60000);const b=await get('request-budget.json');const p=document.createElement('p');p.textContent=b.day+'｜metadata '+b.metadata_requests+'/40｜影像 '+b.image_requests+'/20｜重複跳過 '+b.duplicate_skips;out.append(p);}catch(e){const p=document.createElement('p');p.textContent=e.message;out.append(p);}});
qualityPanel.querySelector('button').onclick=refreshQuality;qualityPanel.addEventListener('toggle',()=>{if(qualityPanel.open)refreshQuality();});

motionPanel.append(document.createTextNode('速度色階：藍 <10、綠 10–30、黃 30–60、橙 60–100、紅 ≥100 km/h；品質越高越不透明；每32像素格保留一筆。'));

/* V4.9.3.4 independent experimental IR directional sampling */
function irArrowScale(length,cap=64){return Number.isFinite(length)&&length>0?Math.min(1,cap/length):0;}
function irDestination(lat,lon,az,km){
 const p=lat*Math.PI/180,l=lon*Math.PI/180,a=az*Math.PI/180,d=km/6371;
 const q=Math.asin(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(a));
 return [q*180/Math.PI,(l+Math.atan2(Math.sin(a)*Math.sin(d)*Math.cos(p),Math.cos(d)-Math.sin(p)*Math.sin(q)))*180/Math.PI];
}
function irSolarAz(lat,day,mode){
 const t=new Date(day+'T12:00:00Z'),n=(t-Date.UTC(t.getUTCFullYear(),0,0))/86400000-.5;
 const dec=23.44*Math.sin(2*Math.PI*(n-81)/365)*Math.PI/180;
 const a=Math.acos(Math.max(-1,Math.min(1,Math.sin(dec)/Math.cos(lat*Math.PI/180))))*180/Math.PI;
 return mode==='sunrise'?a:360-a;
}
function irSample(gray,lat,lon){
 const x=Math.round((lon-114.01)/.02),y=Math.round((28.99-lat)/.02);
 if(x<2||x>=648||y<2||y>=448)return null;
 let sum=0,sq=0;for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){const v=gray[(y+j)*650+x+i];sum+=v;sq+=v*v;}
 return {mean:sum/25,sd:Math.sqrt(Math.max(0,sq/25-(sum/25)**2))};
}
function irVector(v){return [v.lat,v.lon,v.speed_kmh,v.direction_deg,v.quality].every(Number.isFinite)&&v.lat>=20&&v.lat<=29&&v.lon>=114&&v.lon<=127&&v.speed_kmh>=1&&v.speed_kmh<=200&&v.direction_deg>=0&&v.direction_deg<360&&v.quality>=.6&&v.quality<=1;}

function irConfidence(vectors,age){
 return vectors.filter(irVector).map(v=>{
  const near=vectors.filter(u=>u!==v&&irVector(u)).map(u=>({u,d:111.2*Math.hypot(u.lat-v.lat,(u.lon-v.lon)*Math.cos(v.lat*Math.PI/180))})).filter(q=>q.d<=100).sort((a,b)=>a.d-b.d).slice(0,6);
  const agreement=near.length?near.reduce((s,{u})=>s+(Math.cos((u.direction_deg-v.direction_deg)*Math.PI/180)+1)/2,0)/near.length:null;
  const speeds=near.map(q=>q.u.speed_kmh).sort((a,b)=>a-b),median=speeds[Math.floor(speeds.length/2)];
  const anomaly=near.length>=3&&(agreement<.35||v.speed_kmh>Math.max(30,median*3));
  return {...v,agreement,neighbors:near.length,anomaly,confidence:v.quality*(agreement===null?.4:.4+.6*agreement)*Math.max(0,1-age/3600000)*(anomaly?.25:1)};
 });
}
function irAnimationFrame(gray,vectors,minutes,width=260,height=180){
 const out=new Uint8ClampedArray(width*height*4);let count=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let lat=28.99-y*449/(height-1)*.02,lon=114.01+x*649/(width-1)*.02;
  if(minutes){
   const near=vectors.map(v=>({v,d:111.2*Math.hypot(v.lat-lat,(v.lon-lon)*Math.cos(lat*Math.PI/180))})).filter(q=>q.d<=45).sort((a,b)=>a.d-b.d).slice(0,3);
   if(!near.length)continue;
   let e=0,n=0,w=0;for(const q of near){const k=q.v.quality/(5+q.d),a=q.v.direction_deg*Math.PI/180;e+=k*q.v.speed_kmh*Math.sin(a);n+=k*q.v.speed_kmh*Math.cos(a);w+=k;}
   [lat,lon]=irDestination(lat,lon,Math.atan2(-e,-n)*180/Math.PI,Math.hypot(e,n)/w*minutes/60);
  }
  const sx=Math.round((lon-114.01)/.02),sy=Math.round((28.99-lat)/.02);
  if(sx<0||sx>=650||sy<0||sy>=450)continue;
  const i=(y*width+x)*4;out[i]=out[i+1]=out[i+2]=gray[sy*650+sx];out[i+3]=255;count++;
 }
 return {out,coverage:count/(width*height)};
}

function irSector(gray,vectors,lat,lon,az,minutes){
 return [50,100,150,300].map(km=>{
  const samples=[];let supported=0;
  for(const offset of [-15,-10,-5,0,5,10,15]){
   let [y,x]=irDestination(lat,lon,az+offset,km);
   if(minutes){
    const near=vectors.map(v=>({v,d:111.2*Math.hypot(v.lat-y,(v.lon-x)*Math.cos(y*Math.PI/180))})).filter(q=>q.d<=45).sort((a,b)=>a.d-b.d).slice(0,3);
    if(!near.length)continue;
    let e=0,n=0,w=0;for(const q of near){const k=q.v.quality/(5+q.d),a=q.v.direction_deg*Math.PI/180;e+=k*q.v.speed_kmh*Math.sin(a);n+=k*q.v.speed_kmh*Math.cos(a);w+=k;}
    [y,x]=irDestination(y,x,Math.atan2(-e,-n)*180/Math.PI,Math.hypot(e,n)/w*minutes/60);
   }
   const s=irSample(gray,y,x);if(s){samples.push(s);supported++;}
  }
  return {km,count:supported,mean:supported>=4?samples.reduce((a,s)=>a+s.mean,0)/supported:null,sd:supported>=4?samples.reduce((a,s)=>a+s.sd,0)/supported:null};
 });
}
const irPanel=document.createElement('details');irPanel.style.cssText='margin:12px 0;padding:10px;border:1px solid #64748b;border-radius:8px';
irPanel.innerHTML='<summary>V4.9.3.4 太陽方向衛星分析（實驗）</summary><p>點選地圖或 GPS 定位後分析。灰階與紋理不是雲量或遮蔽機率；權重 0%。</p><button type="button">更新衛星分析</button><div role="status"></div>';
analysis.after(irPanel);
const irMsg=irPanel.querySelector('[role=status]'),irRays=L.layerGroup().addTo(map);let irSeq=0;
async function refreshIR(){
 const seq=++irSeq;irRays.clearLayers();if(!irPanel.open)return;
 if(!selected){irMsg.textContent='請先選擇地圖位置';return;}
 const lat=selected.lat,lon=selected.lng,day=date.value.slice(0,10),mode=period.value;
 const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
 if(day!==today){irMsg.textContent='僅分析今日即時衛星，不套用至歷史或未來日期';return;}
 irMsg.textContent='讀取衛星快照…';
 try{
  const read=async(name)=>{const r=await fetch('./satellite/motion/'+name,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('衛星快照不可用');return r;};
  const [m,j,png]=await Promise.all([read('current.json').then(r=>r.json()),read('vectors.json').then(r=>r.json()),read('current.png').then(r=>r.blob())]);
  const age=Date.now()-Date.parse(m.observation_at);
  if(!Number.isFinite(age)||age<0||age>3600000||!['metadata_bracketed','embedded_confirmed'].includes(m.time_quality)||m.observation_at!==j.observation_at||j.algorithm!=='structure_tensor_v1'||!Array.isArray(j.vectors))throw Error('衛星資料過期或版本不同步');
  const bitmap=await createImageBitmap(png);const cv=document.createElement('canvas');cv.width=650;cv.height=450;
  if(bitmap.width!==650||bitmap.height!==450){bitmap.close();throw Error('衛星網格不符');}
  const ctx=cv.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();const rgba=ctx.getImageData(0,0,650,450).data;
  const gray=Uint8Array.from({length:292500},(_,i)=>rgba[i*4]);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',gray)),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==m.frame_sha256)throw Error('影像完整性不符');
  if(seq!==irSeq||!irPanel.open)return;
  const az=irSolarAz(lat,day,mode),vectors=j.vectors.filter(irVector);
  const rows=[0,15,30,60].map(t=>({t,values:irSector(gray,vectors,lat,lon,az,t)}));
  irMsg.textContent='觀測 '+new Date(m.observation_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'｜近似晨昏方位 '+az.toFixed(1)+'°｜±15°｜時間品質 '+(m.verified?'內嵌確認':'XML 前後一致，未獨立確認')+'｜位移時間自衛星觀測起算，非晨昏時刻預報。';
  const table=document.createElement('table');table.style.cssText='width:100%;font-size:12px;table-layout:fixed';const header=table.insertRow();for(const s of ['距離','現在','+15分','+30分','+60分'])header.insertCell().textContent=s;
  for(let i=0;i<4;i++){const row=table.insertRow();row.insertCell().textContent=rows[0].values[i].km+'km';for(const r of rows){const v=r.values[i];row.insertCell().textContent=v.mean===null?'不足 '+v.count+'/7':v.mean.toFixed(0)+' / '+v.sd.toFixed(1)+' ('+v.count+'/7)';}}
  irMsg.append(table,document.createTextNode('數值：平均灰階 / 局部標準差（有效取樣數）。位移僅使用45km內合格向量，至少4/7取樣才顯示；非雲層風場或遮蔽機率。'));
  for(const off of [-15,0,15])L.polyline([[lat,lon],irDestination(lat,lon,az+off,300)],{color:'#a78bfa',weight:2,dashArray:'5 5'}).addTo(irRays);
  for(const km of [50,100,150,300])L.circleMarker(irDestination(lat,lon,az,km),{radius:4,color:'#a78bfa'}).bindTooltip(km+' km').addTo(irRays);
 }catch(e){if(seq===irSeq)irMsg.textContent=e.message+'｜權重 0%';}
}
irPanel.querySelector('button').onclick=refreshIR;irPanel.addEventListener('toggle',refreshIR);
date.addEventListener('change',refreshIR);period.addEventListener('change',refreshIR);setInterval(()=>{if(irPanel.open)refreshIR();},60000);





// Satellite fusion gate: source publication time is not observation time.
function satelliteGate(meta,now,event){
 const t=Date.parse(meta?.observation_at),age=now-t,lead=event-now;
 if(!Number.isFinite(t)||age<0||age>3600000)return {weight:0,reason:'觀測時間未確認或過期'};
 if(meta.geolocation_verified!==true)return {weight:0,reason:'地理定位未驗證'};
 if(meta.cloud_classification_verified!==true)return {weight:0,reason:'雲層分類未驗證'};
 if(lead<0||lead>=10800000)return {weight:0,reason:'超出短時預報範圍'};
 return {weight:0,reason:'等待可信地理雲層特徵及驗證模型'};
}
const satFusion=document.createElement('details');satFusion.style.cssText='margin:12px 0;padding:10px;border:1px solid #64748b;border-radius:8px';
satFusion.innerHTML='<summary>V4.9.3 衛星融合品質檢查（實驗）</summary><p>衛星修正權重：0%｜未驗證影像不影響預報。</p><button type="button">檢查衛星快照</button><p role="status"></p>';
analysis.after(satFusion);
satFusion.querySelector('button').onclick=async()=>{
 const btn=satFusion.querySelector('button'),msg=satFusion.querySelector('[role=status]');btn.disabled=true;
 try{
  const read=async suffix=>{const r=await fetch('./satellite/O-B0030-002'+suffix+'.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
  const m=await read(''),p=await read('-previous').catch(()=>null);
  const fmt=x=>Number.isFinite(Date.parse(x))?new Date(x).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}):'未確認';
  const g=satelliteGate(m,Date.now(),Date.now());
  msg.textContent='來源更新：'+fmt(m.source_last_modified)+'｜下載：'+fmt(m.downloaded_at)+'｜觀測：'+fmt(m.observation_at)+'｜前一影像：'+(p?fmt(p.source_last_modified):'尚未累積')+'｜地理定位：'+(m.geolocation_verified===true?'已驗證':'未驗證')+'｜太陽方向衛星遮蔽：未取得可信特徵｜雲層移動：未取得可信觀測時間及定位｜權重 '+g.weight+'%：'+g.reason;
 }catch(e){msg.textContent='衛星品質資料未同步：'+e.message+'｜權重 0%';}finally{btn.disabled=false;}
};

const aiPanel=document.createElement('details');aiPanel.style.cssText='margin:16px 0;padding:14px;border:1px solid #64748b;border-radius:8px';aiPanel.innerHTML='<summary>AI 實況回報與訓練資料（本機）</summary><p>獨立蒐集正負樣本，AI 權重 0%。不影響預報。</p><form><label>實況照片（本機處理）<input name="photo" type="file" accept="image/jpeg,image/png"></label><img data-preview hidden style="max-width:100%;max-height:200px"><p data-exif></p><fieldset style="border:0;padding:0;margin:8px 0"><legend>觀測日期時間（台灣 UTC+8，24小時制）</legend><div style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:8px"><label>日期<input name="obsDate" type="date" required></label><label>小時<select name="obsHour" required></select></label><label>分鐘<select name="obsMinute" required></select></label></div><input name="observed" type="hidden"></fieldset><label>時段<select name="period"><option value="sunrise">晨間</option><option value="sunset">黃昏</option></select></label><label>緯度<input name="lat" type="number" step="any" min="21.1" max="27.1" required></label><label>經度<input name="lon" type="number" step="any" min="117.4" max="123" required></label><button type="button" data-action="location">將輸入座標定位至地圖</button><button type="button" data-action="from-map">從地圖選點帶入經緯度</button><label>實況強度<select name="grade" required><option value="">請選擇</option><option value="0">0 完全沒有</option><option value="1">1 微弱</option><option value="2">2 局部</option><option value="3">3 明顯</option><option value="4">4 大範圍</option><option value="5">5 極強</option></select></label><label>備註<input name="note" maxlength="500"></label><button type="submit">儲存實況樣本</button></form><p data-count></p><button type="button" data-action="export">匯出 JSON 訓練資料</button><button type="button" data-action="retry">重新配對待處理樣本（每次一筆）</button><p role="status"></p>';analysis.after(aiPanel);
// Move existing controls without recreating them or losing listeners.
aiPanel.before(fusionControl,cwaHealth,validationPanel,qualityPanel,solarPanel,lightPanel,multiPanel);
const aiForm=aiPanel.querySelector('form'), aiMsg=aiPanel.querySelector('[role=status]'), aiKey='firecloud-observations-v1';let aiRows=[];try{const v=JSON.parse(localStorage.getItem(aiKey)||'[]');if(Array.isArray(v))aiRows=v;}catch{aiMsg.textContent='無法讀取舊樣本';}
function aiCount(){aiPanel.querySelector('[data-count]').textContent='本機樣本：'+aiRows.length+' 筆｜已配對氣象：'+aiRows.filter(x=>x.weather_features).length+' 筆｜人工已驗證：'+aiRows.filter(x=>x.verified===true).length+' 筆';if(aiPanel.querySelector('[data-dataset]'))datasetRefresh();if(aiPanel.querySelector('[data-training-count]'))updateTrainingCount();}aiCount();const obsDate=aiForm.elements.obsDate,obsHour=aiForm.elements.obsHour,obsMinute=aiForm.elements.obsMinute;for(const [el,n] of [[obsHour,24],[obsMinute,60]]){for(let i=0;i<n;i++){const v=String(i).padStart(2,'0');el.add(new Option(v,v));}}function syncObserved(){aiForm.elements.observed.value=obsDate.value+'T'+obsHour.value+':'+obsMinute.value;}function setObserved(ms){const t=new Date(ms+28800000).toISOString();obsDate.value=t.slice(0,10);obsHour.value=t.slice(11,13);obsMinute.value=t.slice(14,16);syncObserved();}for(const el of [obsDate,obsHour,obsMinute])el.addEventListener('change',syncObserved);setObserved(Date.now());aiForm.elements.period.value=period.value;
aiPanel.querySelector('[data-action=location]').onclick=()=>{const a=aiForm.elements.lat,b=aiForm.elements.lon;if(!a.value.trim()||!b.value.trim()||!a.checkValidity()||!b.checkValidity()){aiMsg.textContent='請輸入有效的經緯度';return;}const ll=L.latLng(Number(a.value),Number(b.value));selected=ll;map.setView(ll,Math.max(map.getZoom(),10));inspect(ll);aiMsg.textContent='已定位至輸入座標，原始經緯度保持不變';};
aiPanel.querySelector('[data-action=from-map]').onclick=()=>{if(!selected){aiMsg.textContent='請先點選地圖位置';return;}if((aiForm.elements.lat.value||aiForm.elements.lon.value)&&!confirm('以目前地圖選點取代已輸入的經緯度？'))return;aiForm.elements.lat.value=String(selected.lat);aiForm.elements.lon.value=String(selected.lng);aiMsg.textContent='已帶入地圖選點';};
let photoColor=null,photoCanvas=null,photoMeta=null,photoThumb=null,photoBusy=false,photoSeq=0,aiSaving=false;
const photoInput=aiForm.elements.photo, preview=aiPanel.querySelector('[data-preview]'), exifStatus=aiPanel.querySelector('[data-exif]');
const colorPanel=document.createElement('div');colorPanel.innerHTML='<label>天空分析範圍（照片上方比例）<input type="range" min="10" max="100" step="5" value="60"></label><p data-color-result aria-live="polite"></p><button type="button" data-use-grade disabled>採用建議評分</button><small>色彩統計輔助，非 AI 天空分割；請避開地景並人工確認，後製可能影響結果。</small>';preview.after(colorPanel);const crop=colorPanel.querySelector('input'),colorResult=colorPanel.querySelector('[data-color-result]'),useGrade=colorPanel.querySelector('button');function colorFeatures(canvas,ratio){const w=canvas.width,h=Math.max(1,Math.round(canvas.height*ratio)),p=canvas.getContext('2d').getImageData(0,0,w,h).data;let n=0,warm=0,sat=0,red=0,orange=0,magenta=0,dark=0,bright=0;for(let i=0;i<p.length;i+=4){if(p[i+3]<128)continue;const r=p[i]/255,g=p[i+1]/255,b=p[i+2]/255,m=Math.max(r,g,b),l=Math.min(r,g,b),d=m-l;n++;if(m<.12)dark++;if(m>.98&&d<.08)bright++;if(m<.12||d===0)continue;const s=d/m;let hue=60*(m===r?(g-b)/d:m===g?(b-r)/d+2:(r-g)/d+4);if(hue<0)hue+=360;if(s<.22)continue;if(hue<=55||hue>=315){warm++;sat+=s;if(hue<15||hue>=345)red++;else if(hue<=55)orange++;else magenta++;}}const pct=x=>n?Math.round(1000*x/n)/10:0;const score=Math.round(100*(n?warm/n:0)*(.5+.5*(warm?sat/warm:0)));return {method:'hsv-upper-region-v1',sky_region_fraction:ratio,pixel_count:n,warm_pct:pct(warm),red_pct:pct(red),orange_pct:pct(orange),magenta_pct:pct(magenta),mean_warm_saturation:warm?Math.round(1000*sat/warm)/10:0,dark_pct:pct(dark),near_white_pct:pct(bright),color_index:score,suggested_grade:score<5?0:score<15?1:score<30?2:score<50?3:score<75?4:5};}function updateColor(){if(!photoCanvas)return;photoColor=colorFeatures(photoCanvas,Number(crop.value)/100);const f=photoColor;colorResult.textContent='上方 '+crop.value+'%｜暖色 '+f.warm_pct+'%（紅 '+f.red_pct+'%、橙 '+f.orange_pct+'%、洋紅 '+f.magenta_pct+'%）｜暖色平均飽和度 '+f.mean_warm_saturation+'%｜暗部 '+f.dark_pct+'%｜近白 '+f.near_white_pct+'%｜色彩指數 '+f.color_index+'/100｜建議 '+f.suggested_grade+' 級';useGrade.disabled=false;}crop.oninput=updateColor;useGrade.onclick=()=>{if(photoColor)aiForm.elements.grade.value=String(photoColor.suggested_grade);};let exifLib;function getExif(){if(!exifLib)exifLib=import('https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/full.esm.mjs').catch(e=>{exifLib=null;throw e;});return exifLib;}
photoInput.onchange=async()=>{const seq=++photoSeq;photoColor=null;photoCanvas=null;colorResult.textContent='';useGrade.disabled=true;photoMeta=null;photoThumb=null;preview.hidden=true;preview.removeAttribute('src');const file=photoInput.files[0];if(!file){photoBusy=false;return;}photoBusy=true;exifStatus.textContent='解析照片中…';try{if(file.size>30000000)throw Error('照片超過30 MB');const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas'),scale=Math.min(1,480/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const thumb=canvas.toDataURL('image/jpeg',.65);if(seq!==photoSeq)return;photoCanvas=canvas;updateColor();photoThumb=thumb;preview.src=thumb;preview.hidden=false;photoMeta={name:file.name,size:file.size};try{const lib=await getExif();const x=await lib.parse(file,{tiff:true,exif:true,gps:true});if(seq!==photoSeq)return;if(x){const dt=x.DateTimeOriginal;const offset=x.OffsetTimeOriginal;photoMeta={...photoMeta,camera:x.Model??null,iso:x.ISO??null,exposure:x.ExposureTime??null,aperture:x.FNumber??null,focal_length:x.FocalLength??null,offset:offset??null};if(dt instanceof Date&&Number.isFinite(dt.getTime())){const wall=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-')+'T'+String(dt.getHours()).padStart(2,'0')+':'+String(dt.getMinutes()).padStart(2,'0');const ms=Date.parse(wall+(/^[+-][0-9]{2}:[0-9]{2}$/.test(offset||'')?offset:'+08:00'));if(Number.isFinite(ms))setObserved(ms);}if(Number.isFinite(x.latitude)&&Number.isFinite(x.longitude)){aiForm.elements.lat.value=x.latitude;aiForm.elements.lon.value=x.longitude;}}exifStatus.textContent='EXIF 解析完成，請確認時間、GPS 與晨昏；無時區時暫按台灣時間。';}catch{if(seq===photoSeq)exifStatus.textContent='EXIF 無法解析，請手動輸入時間與位置。';}}catch(e){if(seq===photoSeq)exifStatus.textContent=e.message;}finally{if(seq===photoSeq)photoBusy=false;}};
const central=document.createElement('details');central.innerHTML='<summary>中央資料庫同步（授權使用者）</summary><p>僅傳送觀測時間、座標、評分、數值特徵及備註，不傳送照片、檔名或本機審核狀態。請確認有權分享這些資料。</p><label>同步授權碼<input type="password" autocomplete="off"></label><button type="button">同步本機樣本（每次最多20筆）</button><p aria-live="polite"></p>';aiPanel.append(central);
const centralButton=central.querySelector('button'),centralToken=central.querySelector('input'),centralStatus=central.querySelector('[aria-live]');
centralButton.onclick=async()=>{if(!centralToken.value||!confirm('確認將本機觀測位置、時間、評分、數值特徵及備註傳送至中央資料庫？'))return;centralButton.disabled=true;const token=centralToken.value;centralToken.value='';let ok=0;try{const pending=aiRows.filter(x=>!x.central_synced_at).slice(0,20);for(const x of pending){const {observed_at,latitude,longitude,period,grade,note,photo_color_features,photo,weather_features}=x;const r=await fetch('https://taiwan-firecloud-reports.asusm6nb.workers.dev/reports',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({observed_at,latitude,longitude,period,grade,note,photo_color_features,photo:photo?{iso:photo.iso,exposure:photo.exposure,aperture:photo.aperture,focal_length:photo.focal_length}:null,weather_features}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('同步 HTTP '+r.status);const j=await r.json();if(!['saved','duplicate'].includes(j.status))throw Error('同步回應無效');const next=aiRows.map(y=>y.id===x.id?{...y,central_synced_at:new Date().toISOString(),central_sync_status:j.status}:y);localStorage.setItem(aiKey,JSON.stringify(next));aiRows=next;ok++;centralStatus.textContent='已確認 '+ok+' 筆';}centralStatus.textContent='本次完成 '+ok+' 筆｜剩餘 '+aiRows.filter(x=>!x.central_synced_at).length+' 筆；中央樣本須另行審核。';}catch(e){centralStatus.textContent='已確認 '+ok+' 筆；'+e.message+'。未確認資料保留本機，可重試。';}finally{centralButton.disabled=false;}};
const adminPanel=document.createElement('details');adminPanel.innerHTML='<summary>D1 V1.6.6 中央訓練資料管理</summary><label>管理授權碼<input type="password" autocomplete="off"></label><label>觀測月份<input type="month"></label><button type="button" data-admin="stats">月份統計</button><button type="button" data-admin="quality_stats">訓練資格月份統計</button><button type="button" data-admin="training_json">匯出合格訓練 JSON</button><button type="button" data-admin="training_csv">匯出合格訓練 CSV</button><button type="button" data-admin="list">載入樣本</button><button type="button" data-admin="next">下一頁</button><button type="button" data-admin="json">匯出已審核 JSON（單頁）</button><button type="button" data-admin="csv">匯出已審核 CSV（單頁）</button><p>每頁最多50筆審核、200筆匯出；氣象特徵仍待獨立驗證，不可直接訓練。</p><p role="status"></p><div data-admin-results></div>';aiPanel.append(adminPanel);
const adminMonth=adminPanel.querySelector('[type=month]'),adminPassword=adminPanel.querySelector('[type=password]'),adminMsg=adminPanel.querySelector('[role=status]'),adminResults=adminPanel.querySelector('[data-admin-results]');adminMonth.value=new Date(Date.now()+28800000).toISOString().slice(0,7);
let adminCursor='',adminExportCursor='',adminExportFormat='',adminBusy=false;
adminMonth.onchange=()=>{adminCursor='';adminExportCursor='';adminResults.replaceChildren();};
adminPanel.addEventListener('toggle',()=>{if(!adminPanel.open){adminPassword.value='';adminResults.replaceChildren();adminCursor='';adminExportCursor='';}});
async function adminCall(action,cursor='',body={}){if(!adminPassword.value)throw Error('請輸入管理授權碼');const q=new URLSearchParams({action,month:adminMonth.value,cursor});const r=await fetch('https://taiwan-firecloud-reports.asusm6nb.workers.dev/admin/reports?'+q,{method:'POST',headers:{Authorization:'Bearer '+adminPassword.value,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});const j=await r.json();if(!r.ok){const labels={'Archive may not yet be available; retry after six days':'歷史氣象尚未開放','No trusted forecast archive':'無觀測前可信預報封存','No suitable forecast match':'無符合時空及特徵條件的預報','Daily forecast match limit':'今日預報配對額度已用完','Stale sample':'樣本版本已變更，請重新載入','Sample changed':'樣本已變更，請重新載入','Daily archive request limit':'今日歷史氣象查詢額度已用完','Incomplete archive data':'歷史氣象欄位不完整','Invalid archive values':'歷史氣象數值異常','Unauthorized':'管理授權碼錯誤','Database unavailable':'資料庫暫時無法使用'};throw Error('管理 API HTTP '+r.status+'：'+(labels[j.error]||j.error||'未知錯誤')+(j.retry_at?'｜最早重試：'+new Date(j.retry_at).toLocaleString('sv-SE',{timeZone:'Asia/Taipei'})+'（台灣時間）':''));}return j;}
function adminReportCard(r){
 const box=document.createElement('article');box.style.cssText='border:1px solid #64748b;border-radius:12px;padding:12px;margin:12px 0;min-width:0;overflow-wrap:anywhere';
 const add=(tag,value,parent=box)=>{const el=document.createElement(tag);el.textContent=value;parent.append(el);return el;};
 let payload={};try{payload=JSON.parse(r.payload)||{};}catch{}
 const labels={verified:'審核通過',rejected:'審核退回',pending:'待審核'};
 const status=add('h3','中央樣本｜'+(labels[r.review_status]||r.review_status));
 const t=new Date(r.observed_at);add('p',(Number.isFinite(t.getTime())?t.toLocaleString('sv-SE',{timeZone:'Asia/Taipei',hourCycle:'h23'}):'時間異常')+'（台灣時間）｜'+(r.period==='sunrise'?'晨間':r.period==='sunset'?'黃昏':'未知時段'));
 add('p','人工評分：'+r.grade+' / 5｜AI 建議：'+(payload.photo_color_features?.suggested_grade??'未提供')+'｜暖色比例：'+(Number.isFinite(payload.photo_color_features?.warm_pct)?payload.photo_color_features.warm_pct+'%':'未提供'));
 add('p','備註：'+(payload.note||'無'));
 const lat=r.latitude,lon=r.longitude,valid=Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=21.1&&lat<=27.1&&lon>=117.4&&lon<=123;
 add('p','GPS：'+lat+', '+lon);
 const warnings=[];if(!valid)warnings.push('座標超出系統範圍');else if(lon<119.3||lon>122.1||lat<21.8||lat>25.4)warnings.push('座標位於台灣本島常見範圍之外（可能為離島或海域），請核對原始照片');if(!Number.isFinite(t.getTime()))warnings.push('觀測時間異常');if(!Number.isInteger(r.grade)||r.grade<0||r.grade>5)warnings.push('評分異常');
 if(warnings.length)add('p','⚠ '+warnings.join('；')).style.color='#fbbf24';
 const qualityLabels={invalid_payload:'資料格式異常',invalid_time:'觀測時間異常',invalid_gps:'GPS 超出範圍',gps_needs_confirmation:'GPS 需人工核對',invalid_label:'時段或評分異常',review_required:'尚未通過人工審核',historical_missing_or_invalid:'歷史氣象尚未配對或不完整',trusted_forecast_join_missing:'缺少可信的觀測前預報配對'};
 const qualityLine=add('p',r.quality?.eligible?'訓練資格：合格':'訓練資格：不合格｜'+(r.quality?.reasons||['trusted_forecast_join_missing']).map(k=>qualityLabels[k]||k).join('；'));qualityLine.style.color=r.quality?.eligible?'#86efac':'#fbbf24';
 if(valid){const a=add('a','在 OpenStreetMap 查看 GPS');a.href='https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=12/'+lat+'/'+lon;a.target='_blank';a.rel='noopener noreferrer';}
 const details=document.createElement('details');box.append(details);add('summary','查看完整原始資料',details);const p=add('pre',JSON.stringify(r,null,2),details);p.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto';
 const edit=document.createElement('details');box.append(edit);add('summary','GPS 座標修正與異動紀錄',edit);
 add('p','原始 GPS：'+(payload.gps_original||[lat,lon]).join(', '),edit);
 const field=(label,type,value)=>{const l=add('label',label,edit),i=document.createElement('input');i.type=type;i.value=value;l.append(i);return i;};
 const la=field('修正緯度','number',lat),lo=field('修正經度','number',lon),reason=field('修正原因','text','');la.step=lo.step='0.00001';reason.maxLength=300;
 const mapBox=document.createElement('div');mapBox.style.cssText='height:240px;margin:8px 0';edit.append(mapBox);let picker;
 edit.addEventListener('toggle',()=>{if(!edit.open)return;if(!picker){picker=L.map(mapBox).setView(valid?[lat,lon]:[23.7,120.9],10);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(picker);const pin=L.marker(valid?[lat,lon]:[23.7,120.9]).addTo(picker);picker.on('click',e=>{la.value=e.latlng.lat.toFixed(5);lo.value=e.latlng.lng.toFixed(5);pin.setLatLng(e.latlng);});}requestAnimationFrame(()=>picker.invalidateSize());});
 add('p','點選地圖或手動輸入座標；儲存後恢復待審核並清除現行氣象特徵。',edit);
 const save=add('button','儲存 GPS 修正',edit);save.type='button';save.onclick=async()=>{if(adminBusy)return;const latitude=la.valueAsNumber,longitude=lo.valueAsNumber;if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<21.1||latitude>27.1||longitude<117.4||longitude>123||!reason.value.trim()){adminMsg.textContent='請填寫有效座標及修正原因';return;}if(!confirm('確認修正座標並使舊氣象資料失效？'))return;adminBusy=true;adminMonth.disabled=true;try{await adminCall('gps','',{key:r.report_key,latitude,longitude,old_latitude:lat,old_longitude:lon,previous:r.review_status,revision:payload.gps_history?.length||0,reason:reason.value.trim()});adminResults.replaceChildren();adminCursor='';adminExportCursor='';adminMsg.textContent='GPS 已修正，請重新載入樣本';}catch(e){adminMsg.textContent=e.message;}finally{adminBusy=false;adminMonth.disabled=false;}};
 const audit=document.createElement('details');edit.append(audit);add('summary','歷次修正紀錄',audit);add('pre',JSON.stringify(payload.gps_history||[],null,2),audit).style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto';
 const f=payload.forecast_match;if(f)add('p','封存預報｜擷取 '+new Date(f.fetched).toISOString()+'｜提前 '+f.lead_hours.toFixed(2)+' 小時｜距離 '+f.distance_km.toFixed(1)+' km');
 const fm=add('button','配對可信歷史預報');fm.type='button';fm.onclick=async()=>{if(adminBusy)return;adminBusy=true;adminMonth.disabled=true;try{await adminCall('forecast','',{key:r.report_key,revision:payload.gps_history?.length||0});adminResults.replaceChildren();adminCursor='';adminMsg.textContent='預報配對完成，請重新載入樣本';}catch(e){adminMsg.textContent=e.message;}finally{adminBusy=false;adminMonth.disabled=false;}};
 const hist=payload.historical_match;
 if(hist){add('p','歷史再分析：'+hist.hour+' UTC｜'+hist.source);add('p','CWA 比對：'+(hist.cwa?.status==='comparison_only'?'測站 '+hist.cwa.station+'，距離 '+Number(hist.cwa.distance_km).toFixed(1)+' km':'無符合時空範圍的測站'));const d=document.createElement('details');box.append(d);add('summary','歷史氣象配對詳情',d);add('pre',JSON.stringify(hist,null,2),d).style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';}
 const rematch=add('button','重新配對歷史氣象');rematch.type='button';rematch.onclick=async()=>{if(adminBusy)return;adminBusy=true;adminMonth.disabled=true;try{await adminCall('weather','',{key:r.report_key,revision:payload.gps_history?.length||0});adminResults.replaceChildren();adminCursor='';adminMsg.textContent='歷史氣象已配對，請重新載入；不可直接用於預報訓練';}catch(e){adminMsg.textContent=e.message;}finally{adminBusy=false;adminMonth.disabled=false;}};
 const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:12px';box.append(controls);
 for(const value of ['verified','rejected','pending']){const b=add('button',labels[value],controls);b.type='button';b.style.cssText='flex:1 1 100px;width:auto';b.onclick=async()=>{if(adminBusy||!confirm('確認變更為「'+labels[value]+'」？'+(value==='verified'?' 請先核對原始照片、時間及座標。':'')))return;adminBusy=true;adminMonth.disabled=true;try{await adminCall('review','',{key:r.report_key,previous:r.review_status,status:value,revision:payload.gps_history?.length||0});r.review_status=value;status.textContent='中央樣本｜'+labels[value];p.textContent=JSON.stringify(r,null,2);qualityLine.textContent='審核已更新；請重新載入以刷新訓練資格';adminMsg.textContent='審核已更新';}catch(e){adminMsg.textContent=e.message;}finally{adminBusy=false;adminMonth.disabled=false;}};}
 return box;
}
function adminDownload(rows,format){const records=rows.map(({payload,...r})=>({...r,features:JSON.parse(payload),training_ready:false}));let data=JSON.stringify(records,null,2);if(format==='csv'){const keys=['observed_at','latitude','longitude','period','grade','review_status','training_ready','features'];const cell=v=>'"'+String(typeof v==='object'?JSON.stringify(v):v??'').replace(/^[=+@-]/,"'const historyFields=").replace(/"/g,'""')+'"';data=[keys.join(','),...records.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');}const u=URL.createObjectURL(new Blob([data],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}));const a=document.createElement('a');a.href=u;a.download='central-reviewed-'+adminMonth.value+'-'+Date.now()+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
adminPanel.onclick=async e=>{const btn=e.target.closest('button[data-admin]');if(!btn||adminBusy)return;adminBusy=true;adminPanel.querySelectorAll('button').forEach(b=>b.disabled=true);adminMonth.disabled=true;try{const action=btn.dataset.admin;if(action==='quality_stats'){const j=await adminCall(action);adminResults.replaceChildren();for(const r of j.rows){const p=document.createElement('p');p.textContent=r.month+'｜'+(r.period==='sunrise'?'晨間':'黃昏')+'｜合格 '+r.eligible+'／'+r.total+' 筆｜不合格 '+r.ineligible;adminResults.append(p);}adminMsg.textContent='訓練資格統計（缺少可信預報配對時一律不合格）';}else if(action==='training_json'||action==='training_csv'){if(adminExportFormat!==action){adminExportCursor='';adminExportFormat=action;}const j=await adminCall('training_export',adminExportCursor);const format=action.split('_')[1],keys=['observed_at','latitude','longitude','period','grade','forecast_fetched_at','forecast_valid_at','lead_hours','archive_sha256','forecast_features'],cell=v=>'"'+String(typeof v==='object'?JSON.stringify(v):v??'').replace(/"/g,'""')+'"',data=format==='json'?JSON.stringify(j.rows,null,2):[keys.join(','),...j.rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');const u=URL.createObjectURL(new Blob([data],{type:format==='json'?'application/json':'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='central-training-'+adminMonth.value+'-'+Date.now()+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);adminExportCursor=j.next||'';adminMsg.textContent='本頁合格 '+j.rows.length+' 筆'+(j.next?'｜再次按相同格式匯出下一頁':'｜本月匯出完成');}else if(action==='stats'){const j=await adminCall('stats');adminResults.replaceChildren();for(const r of j.rows){const p=document.createElement('p');p.textContent=r.month+'｜'+r.period+'｜'+r.review_status+'｜'+r.count+' 筆｜平均 '+Number(r.mean_grade).toFixed(2);adminResults.append(p);}adminMsg.textContent='中央總數 '+j.rows.reduce((n,r)=>n+r.count,0)+' 筆';}else if(action==='list'||action==='next'){if(action==='next'&&!adminCursor)throw Error('沒有下一頁');const j=await adminCall('list',action==='list'?'':adminCursor);adminCursor=j.next||'';adminResults.replaceChildren();for(const r of j.rows)adminResults.append(adminReportCard(r));adminMsg.textContent='本頁 '+j.rows.length+' 筆'+(j.next?'｜尚有下一頁':'｜最後一頁');}else{if(adminExportFormat!==action){adminExportCursor='';adminExportFormat=action;}const j=await adminCall('export',adminExportCursor);adminDownload(j.rows,action);adminExportCursor=j.next||'';adminMsg.textContent='已匯出 '+j.rows.length+' 筆'+(j.next?'｜再次按相同格式匯出下一頁':'｜本月匯出完成');}}catch(e){adminMsg.textContent=e.message;}finally{adminBusy=false;adminMonth.disabled=false;adminPanel.querySelectorAll('button').forEach(b=>b.disabled=false);}};
const historyFields=['temperature_2m','relative_humidity_2m','precipitation','cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','wind_speed_10m','wind_direction_10m','surface_pressure'];
async function matchHistory(row){throw Error('免費額度保護：本機直接歷史 API 已停用，請先同步中央樣本，再由管理面板配對歷史氣象');}
aiForm.onsubmit=async e=>{e.preventDefault();if(aiSaving||photoBusy)return;syncObserved();const f=new FormData(aiForm), observed=String(f.get('observed'))+'+08:00',ms=Date.parse(observed),lat=Number(f.get('lat')),lon=Number(f.get('lon')),grade=Number(f.get('grade'));if(!Number.isFinite(ms)||ms>Date.now()||!Number.isInteger(grade)||grade<0||grade>5||!Number.isFinite(lat)||!Number.isFinite(lon)){aiMsg.textContent='請確認實際觀測時間及位置、強度';return;}const row={schema_version:1,id:crypto.randomUUID(),observed_at:observed,latitude:lat,longitude:lon,period:String(f.get('period')),grade,note:String(f.get('note')),verified:false,weather_features:null,created_at:new Date().toISOString()};if(aiRows.some(x=>x.observed_at===row.observed_at&&x.latitude===lat&&x.longitude===lon&&x.period===row.period)){aiMsg.textContent='已有相同觀測紀錄';return;}aiSaving=true;const submit=aiForm.querySelector('[type=submit]');submit.disabled=true;row.schema_version=3;row.photo_color_features=photoColor;row.photo=photoMeta;row.photo_thumbnail=photoThumb;try{aiMsg.textContent='正在配對歷史氣象…';try{row.weather_features=await matchHistory(row);row.weather_match_status='matched';}catch(e){row.weather_match_status='pending';row.weather_match_error=e.message;}const next=[...aiRows,row];localStorage.setItem(aiKey,JSON.stringify(next));aiRows=next;aiCount();aiMsg.textContent='已儲存本機樣本｜'+(row.weather_features?'歷史氣象已配對':'歷史氣象待配對')+'｜請定期匯出備份。';}catch{aiMsg.textContent='儲存失敗，請先匯出備份並檢查瀏覽器空間。';}finally{aiSaving=false;submit.disabled=false;}};
aiPanel.querySelector('[data-action=retry]').onclick=async()=>{if(aiSaving)return;const row=aiRows.find(x=>!x.weather_features);if(!row){aiMsg.textContent='沒有待配對樣本';return;}aiSaving=true;try{const updated={...row,weather_features:await matchHistory(row),weather_match_status:'matched'};delete updated.weather_match_error;const next=aiRows.map(x=>x.id===row.id?updated:x);localStorage.setItem(aiKey,JSON.stringify(next));aiRows=next;aiCount();aiMsg.textContent='歷史氣象配對成功';}catch(e){aiMsg.textContent='配對失敗：'+e.message;}finally{aiSaving=false;}};
aiPanel.querySelector('[data-action=export]').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(aiRows,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='firecloud-observations.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
const dataset=document.createElement('details');dataset.dataset.dataset='1';dataset.style.cssText='margin-top:12px;border-top:1px solid #64748b;padding-top:12px';dataset.innerHTML='<summary>AI 訓練資料集管理 V4.3.1</summary><p data-stats></p><label>時段<select data-period><option value="">全部</option><option value="sunrise">晨間</option><option value="sunset">黃昏</option></select></label><label>樣本狀態<select data-filter><option value="">全部</option><option value="pending">待配對</option><option value="review">待驗證</option><option value="ready">可供訓練候選</option></select></label><label>匯入 JSON 備份<input type="file" accept=".json,application/json" data-import></label><button type="button" data-training>匯出已驗證訓練候選 JSON（不含照片）</button><div data-list></div><p data-message role="status"></p>';aiPanel.append(dataset);
const dsMsg=dataset.querySelector('[data-message]'),dsList=dataset.querySelector('[data-list]');const dsOpen=new Set(),dsLimits=new Map();
function validObservation(x){return x&&typeof x.id==='string'&&x.id.length>0&&x.id.length<=100&&[1,2,3].includes(x.schema_version)&&typeof x.observed_at==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+08:00$/.test(x.observed_at)&&Number.isFinite(Date.parse(x.observed_at))&&Date.parse(x.observed_at)<=Date.now()&&Number.isFinite(x.latitude)&&x.latitude>=21.1&&x.latitude<=27.1&&Number.isFinite(x.longitude)&&x.longitude>=117.4&&x.longitude<=123&&['sunrise','sunset'].includes(x.period)&&Number.isInteger(x.grade)&&x.grade>=0&&x.grade<=5;}
function readyObservation(x){return validObservation(x)&&x.verified===true&&x.weather_features?.source==='Open-Meteo historical reanalysis'&&historyFields.every(f=>Number.isFinite(x.weather_features?.values?.[f]))&&Number.isFinite(Date.parse(x.weather_features.matched_at))&&Math.abs(Date.parse(x.weather_features.matched_at)-Date.parse(x.observed_at))<=3600000;}
function observationKey(x){return JSON.stringify([Date.parse(x.observed_at),x.latitude,x.longitude,x.period]);}
function datasetSave(next){if(aiSaving){dsMsg.textContent='氣象配對進行中，請稍候';return false;}try{localStorage.setItem(aiKey,JSON.stringify(next));aiRows=next;aiCount();return true;}catch{dsMsg.textContent='儲存失敗，請匯出備份並檢查空間';return false;}}
function datasetRefresh(){const d=aiPanel.querySelector('[data-dataset]');if(!d)return;const rows=aiRows.filter(validObservation),ready=rows.filter(readyObservation);d.querySelector('[data-stats]').textContent='有效樣本 '+rows.length+'｜晨間 '+rows.filter(x=>x.period==='sunrise').length+'｜黃昏 '+rows.filter(x=>x.period==='sunset').length+'｜0級 '+rows.filter(x=>x.grade===0).length+'｜1–5級 '+rows.filter(x=>x.grade>0).length+'｜訓練候選 '+ready.length+'｜格式異常 '+(aiRows.length-rows.length);const p=d.querySelector('[data-period]').value,f=d.querySelector('[data-filter]').value,filtered=rows.filter(x=>(!p||x.period===p)&&(!f||(f==='pending'?!x.weather_features:f==='review'?x.verified!==true:readyObservation(x)))).sort((a,b)=>Date.parse(b.observed_at)-Date.parse(a.observed_at));const list=d.querySelector('[data-list]');list.replaceChildren();const months=new Map();for(const x of filtered){const key=x.observed_at.slice(0,7);if(!months.has(key))months.set(key,[]);months.get(key).push(x);}for(const [month,items] of months){const group=document.createElement('details');group.style.cssText='margin:8px 0;padding:8px;border:1px solid #64748b;border-radius:8px';const summary=document.createElement('summary');summary.textContent=month.slice(0,4)+' 年 '+month.slice(5)+' 月｜'+items.length+' 筆｜訓練候選 '+items.filter(readyObservation).length+' 筆';group.append(summary);group.open=dsOpen.has(month);group.ontoggle=()=>{if(group.open)dsOpen.add(month);else dsOpen.delete(month);};list.append(group);const limit=dsLimits.get(month)||20;for(const x of items.slice(0,limit)){const card=document.createElement('div');card.style.cssText='border:1px solid #64748b;border-radius:8px;padding:10px;margin:8px 0';const title=document.createElement('p');title.textContent=x.observed_at.replace('T',' ').replace('+08:00','')+'｜'+(x.period==='sunrise'?'晨間':'黃昏')+'｜'+x.latitude.toFixed(4)+', '+x.longitude.toFixed(4);card.append(title);if(typeof x.photo_thumbnail==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.photo_thumbnail)){const img=document.createElement('img');img.src=x.photo_thumbnail;img.style.cssText='max-width:100%;max-height:120px';card.append(img);}const info=document.createElement('p');info.textContent=(x.weather_features?'已有氣象':'待配對')+'｜'+(readyObservation(x)?'訓練候選':x.verified?'已驗證／特徵不足':'待人工驗證')+'｜色彩指數 '+(x.photo_color_features?.color_index??'無');card.append(info);const grade=document.createElement('select');for(let i=0;i<=5;i++)grade.add(new Option(i+' 級',String(i)));grade.value=String(x.grade);const note=document.createElement('input');note.value=typeof x.note==='string'?x.note:'';note.maxLength=500;note.placeholder='備註';const verify=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=x.verified===true;check.style.cssText='width:auto;min-height:0';verify.append(check,document.createTextNode(' 人工確認時間、位置及實況評分'));const save=document.createElement('button');save.type='button';save.textContent='儲存修正';save.onclick=()=>{if(datasetSave(aiRows.map(y=>y.id===x.id?{...y,grade:Number(grade.value),note:note.value,verified:check.checked,reviewed_at:check.checked?new Date().toISOString():null}:y)))dsMsg.textContent='樣本已更新';};const del=document.createElement('button');del.type='button';del.textContent='刪除樣本';del.onclick=()=>{if(confirm('確定刪除此樣本？')&&datasetSave(aiRows.filter(y=>y.id!==x.id)))dsMsg.textContent='樣本已刪除';};card.append(grade,note,verify,save,del);group.append(card);}if(items.length>limit){const more=document.createElement('button');more.type='button';more.textContent='顯示更多（剩餘 '+(items.length-limit)+' 筆）';more.onclick=()=>{dsOpen.add(month);dsLimits.set(month,limit+20);datasetRefresh();};group.append(more);}}if(!filtered.length)list.textContent='沒有符合條件的樣本';}
for(const el of dataset.querySelectorAll('[data-period],[data-filter]'))el.onchange=()=>{dsLimits.clear();datasetRefresh();};
dataset.querySelector('[data-import]').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>10000000)throw Error('檔案超過10 MB');const rows=JSON.parse(await file.text());if(!Array.isArray(rows))throw Error('必須是樣本陣列');const next=[...aiRows],ids=new Set(next.map(x=>x.id)),keys=new Set(next.filter(validObservation).map(observationKey));let added=0,skipped=0;for(const x of rows){if(!validObservation(x)||ids.has(x.id)||keys.has(observationKey(x))){skipped++;continue;}next.push({...x,verified:false,reviewed_at:null});ids.add(x.id);keys.add(observationKey(x));added++;}if(datasetSave(next))dsMsg.textContent='匯入 '+added+' 筆，略過重複或無效 '+skipped+' 筆；匯入樣本需重新人工驗證。';}catch(err){dsMsg.textContent='匯入失敗：'+err.message;}finally{e.target.value='';}};
dataset.querySelector('[data-training]').onclick=()=>{const rows=aiRows.filter(readyObservation).map(x=>({schema_version:x.schema_version,id:x.id,observed_at:x.observed_at,latitude:x.latitude,longitude:x.longitude,period:x.period,grade:x.grade,verified:true,weather_features:x.weather_features,photo_color_features:x.photo_color_features??null}));if(!rows.length){dsMsg.textContent='尚無已驗證且氣象欄位完整的樣本';return;}const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='firecloud-training-candidates.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};datasetRefresh();
const trainInfo=document.createElement('details');trainInfo.innerHTML='<summary>V4.5 LightGBM 訓練準備狀態</summary><p data-training-count></p><p>至少150筆合格樣本，晨昏各至少75筆及10個觀測日期。實際訓練另檢查日期切分及正負樣本分布。歷史再分析模型不等於未來預報驗證，AI 權重0%。</p><p>匯出訓練候選 JSON 後，可在本機執行 Python 訓練，或自行確認資料隱私後放入私人 GitHub repository 的 training-data/firecloud-training-candidates.json，觸發 Actions。網站不會自動上傳資料。</p>';dataset.after(trainInfo);function updateTrainingCount(){const rows=aiRows.filter(readyObservation);trainInfo.querySelector('[data-training-count]').textContent='訓練候選 '+rows.length+'/150｜晨間 '+rows.filter(x=>x.period==='sunrise').length+'/75｜黃昏 '+rows.filter(x=>x.period==='sunset').length+'/75';}updateTrainingCount();
const evalPanel=document.createElement('details');evalPanel.style.cssText='margin:12px 0;padding:12px;border:1px solid #64748b;border-radius:8px';evalPanel.innerHTML='<summary>V4.6 AI 模型驗證儀表板</summary><p>歷史再分析留出日期驗證，非未來24小時預報準確率。AI 預測權重 0%。</p><label>匯入 GitHub Actions 訓練報告 report.json<input type="file" accept=".json,application/json" data-report></label><p data-eval-status role="status">等待訓練報告</p><div data-eval-body></div>';trainInfo.after(evalPanel);const evalStatus=evalPanel.querySelector('[data-eval-status]'),evalBody=evalPanel.querySelector('[data-eval-body]');const evalNames=['氣溫','相對濕度','降水','總雲量','低層雲','中層雲','高層雲','風速','風向','氣壓'];
function validateEval(r){const count=x=>Number.isSafeInteger(x)&&x>=0,metric=x=>Number.isFinite(x)&&x>=0&&x<=5;if(!r||!['4.5','4.6'].includes(r.version)||r.source!=='historical reanalysis'||r.operational_forecast_validated!==false||!count(r.accepted)||!count(r.rejected))throw Error('不支援的訓練報告');let total=0;for(const p of ['sunrise','sunset']){const m=r.models?.[p];if(!m||!count(m.samples)||!count(m.days)||!['insufficient','trained_experimental'].includes(m.status))throw Error('模型欄位不完整');total+=m.samples;if(m.status==='trained_experimental'){if(!count(m.train)||!count(m.test)||m.test===0||m.train+m.test!==m.samples||![m.mae,m.rmse,m.baseline_mae].every(metric)||!historyFields.every(k=>Number.isFinite(m.importance?.[k])&&m.importance[k]>=0))throw Error('模型指標不合法');if(r.version==='4.6'){const cm=m.confusion_matrix;if(!Array.isArray(cm)||cm.length!==6||!cm.every(row=>Array.isArray(row)&&row.length===6&&row.every(count))||cm.flat().reduce((a,b)=>a+b,0)!==m.test||![m.exact_grade_rate,m.within_one_grade_rate].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!Number.isFinite(m.bias)||Math.abs(m.bias)>5)throw Error('分級驗證資料不合法');}}}if(total!==r.accepted)throw Error('樣本總數不一致');return r;}
function renderEval(r){evalBody.replaceChildren();const line=(parent,s,tag='p')=>{const e=document.createElement(tag);e.textContent=s;parent.append(e);return e;};line(evalBody,'合格 '+r.accepted+' 筆｜排除 '+r.rejected+' 筆｜報告 V'+r.version+(r.generated_at?'｜產生 '+r.generated_at:''));for(const p of ['sunrise','sunset']){const m=r.models[p],card=document.createElement('section');card.style.cssText='border:1px solid #64748b;border-radius:8px;padding:10px;margin:8px 0';evalBody.append(card);line(card,p==='sunrise'?'晨間模型':'黃昏模型','h3');line(card,'樣本 '+m.samples+' 筆｜觀測日 '+m.days+' 天');if(m.status!=='trained_experimental'){line(card,'資料不足，尚無驗證指標');continue;}line(card,'訓練 '+m.train+' 筆｜驗證 '+m.test+' 筆｜驗證起日 '+String(m.test_start??'未知'));line(card,'MAE '+m.mae.toFixed(3)+' 級｜RMSE '+m.rmse.toFixed(3)+' 級｜基準 MAE '+m.baseline_mae.toFixed(3)+' 級');line(card,m.baseline_mae>0?'相對基準 MAE 改善 '+(100*(1-m.mae/m.baseline_mae)).toFixed(1)+'%':'基準 MAE 為0，不計相對改善');if(r.version==='4.6'){line(card,'完全同級 '+(100*m.exact_grade_rate).toFixed(1)+'%｜誤差一級內 '+(100*m.within_one_grade_rate).toFixed(1)+'%｜平均偏差 '+m.bias.toFixed(3)+' 級');line(card,'混淆矩陣：列為實況、欄為預測（0–5級）');const table=document.createElement('table');table.style.cssText='width:100%;font-size:12px;text-align:center';for(let i=-1;i<6;i++){const tr=document.createElement('tr');for(let j=-1;j<6;j++){const td=document.createElement(i<0||j<0?'th':'td');td.textContent=i<0?(j<0?'實/預':String(j)):j<0?String(i):String(m.confusion_matrix[i][j]);if(i===j&&i>=0)td.style.background='rgba(22,163,74,.25)';tr.append(td);}table.append(tr);}card.append(table);}line(card,'特徵重要性（gain 相對占比）');const values=historyFields.map((k,i)=>({name:evalNames[i],v:m.importance[k]})).sort((a,b)=>b.v-a.v),sum=values.reduce((a,b)=>a+b.v,0);for(const v of values){const pct=sum?100*v.v/sum:0;line(card,v.name+' '+pct.toFixed(1)+'%');const bar=document.createElement('progress');bar.max=100;bar.value=pct;bar.style.width='100%';card.append(bar);}}}
evalPanel.querySelector('[data-report]').onchange=async e=>{const file=e.target.files[0];if(!file)return;evalBody.replaceChildren();try{if(file.size>2000000)throw Error('報告超過2 MB');const r=validateEval(JSON.parse(await file.text()));renderEval(r);evalStatus.textContent='已載入本機訓練報告（未驗證來源真實性）';}catch(err){evalStatus.textContent='報告讀取失敗：'+err.message;}finally{e.target.value='';}};
const blendPanel=document.createElement('details');blendPanel.style.cssText='margin:12px 0;padding:12px;border:1px solid #64748b;border-radius:8px';blendPanel.innerHTML='<summary>V4.7 AI 預測權重最佳化（研究）</summary><p>正式 AI 權重固定 0%。匯入同一預報時效、同一目標的原始演算法與 AI 事前預測及實況配對資料。三者必須為同一 0–5 級尺度；不可直接將未校準的 0–100 指數視為等級。</p><label>配對預報 JSON<input type="file" accept=".json,application/json" data-blend-file></label><p data-blend-status role="status">等待獨立配對預報資料</p><div data-blend-results></div><button type="button" data-blend-export disabled>匯出研究權重報告</button>';evalPanel.after(blendPanel);
const blendStatus=blendPanel.querySelector('[data-blend-status]'),blendResults=blendPanel.querySelector('[data-blend-results]'),blendExport=blendPanel.querySelector('[data-blend-export]');let blendReport=null;
function optimizeBlend(rows){const days=[...new Set(rows.map(r=>r.day))].sort();const result={samples:rows.length,days:days.length,status:'insufficient',recommended_weight:0};if(rows.length<75||days.length<15)return result;const cutoff=days[Math.floor(days.length*.7)],fit=rows.filter(r=>r.day<cutoff),test=rows.filter(r=>r.day>=cutoff);if(fit.length<50||test.length<20||new Set(test.map(r=>r.day)).size<5||[fit,test].some(s=>new Set(s.map(r=>r.actual>0)).size<2))return result;const mae=(s,w)=>s.reduce((a,r)=>a+Math.abs((1-w)*r.baseline+w*r.ai-r.actual),0)/s.length;const curve=Array.from({length:101},(_,i)=>({weight:i/100,mae:mae(fit,i/100)}));const best=curve.reduce((a,b)=>b.mae<a.mae-1e-10?b:a);const base=mae(test,0),mixed=mae(test,best.weight),ai=mae(test,1);const pass=best.weight>0&&base>0&&mixed<=base*.95;return {...result,status:pass?'research_candidate':'fallback',fit_samples:fit.length,test_samples:test.length,test_start:cutoff,search_weight:best.weight,recommended_weight:pass?best.weight:0,baseline_mae:base,mixed_mae:mixed,ai_mae:ai,curve};}
function parseBlend(raw){if(!raw||raw.schema_version!==1||raw.source!=='archived_pre_event_forecasts'||raw.scale!=='grade_0_5'||typeof raw.model_id!=='string'||!raw.model_id.trim()||typeof raw.baseline_id!=='string'||!raw.baseline_id.trim()||!Array.isArray(raw.rows)||!Number.isFinite(raw.lead_hours)||raw.lead_hours<=0||raw.lead_hours>24)throw Error('不支援的配對資料格式');const seen=new Set();return raw.rows.map(r=>{const t=Date.parse(r.valid_at),i=Date.parse(r.issued_at),trained=Date.parse(r.model_trained_at);if(!['sunrise','sunset'].includes(r.period)||!Number.isFinite(t)||!Number.isFinite(i)||!Number.isFinite(trained)||trained>i||i>=t||t>Date.now()||Math.abs((t-i)/3600000-raw.lead_hours)>0.5||r.verified!==true||!Number.isFinite(r.latitude)||r.latitude<21.1||r.latitude>27.1||!Number.isFinite(r.longitude)||r.longitude<117.4||r.longitude>123||!Number.isInteger(r.actual)||![r.actual,r.baseline,r.ai].every(v=>Number.isFinite(v)&&v>=0&&v<=5))throw Error('配對樣本時間、位置或評分不合法');const key=JSON.stringify([t,r.period,r.latitude,r.longitude]);if(seen.has(key))throw Error('配對資料含重複樣本');seen.add(key);return {...r,day:new Date(t+28800000).toISOString().slice(0,10)};});}
blendPanel.querySelector('[data-blend-file]').onchange=async e=>{const file=e.target.files[0];if(!file)return;blendReport=null;blendExport.disabled=true;blendResults.replaceChildren();try{if(file.size>5000000)throw Error('檔案超過5 MB');const raw=JSON.parse(await file.text()),rows=parseBlend(raw);blendReport={version:'4.7',model_id:raw.model_id,baseline_id:raw.baseline_id,lead_hours:raw.lead_hours,generated_at:new Date().toISOString(),operational_weight:0,provenance_verified:false,models:{}};for(const period of ['sunrise','sunset']){const m=optimizeBlend(rows.filter(r=>r.period===period));blendReport.models[period]=m;const box=document.createElement('section');box.style.cssText='border:1px solid #64748b;border-radius:8px;padding:10px;margin:8px 0';const line=s=>{const p=document.createElement('p');p.textContent=s;box.append(p);};line((period==='sunrise'?'晨間':'黃昏')+'｜'+m.samples+' 筆｜'+m.days+' 日');if(m.status==='insufficient')line('資料不足，建議 AI 權重 0%');else{line('搜尋權重 '+Math.round(m.search_weight*100)+'%｜研究建議 '+Math.round(m.recommended_weight*100)+'%');line('獨立驗證 '+m.test_samples+' 筆｜原始 MAE '+m.baseline_mae.toFixed(3)+'｜AI MAE '+m.ai_mae.toFixed(3)+'｜混合 MAE '+m.mixed_mae.toFixed(3));line(m.status==='fallback'?'未達改善門檻，退回原始演算法':'達研究門檻，仍不啟用正式預測');}blendResults.append(box);}blendExport.disabled=false;blendStatus.textContent='研究分析完成；匯入資料來源未經獨立查證，正式權重仍為0%';}catch(err){blendStatus.textContent='分析失敗：'+err.message;}finally{e.target.value='';}};
blendExport.onclick=()=>{if(!blendReport)return;const url=URL.createObjectURL(new Blob([JSON.stringify(blendReport,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='firecloud-blend-research.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
const lifecycle=document.createElement('details');lifecycle.innerHTML='<summary>V4.8 AI 持續學習與版本管理</summary><p>每週一台灣時間03:23排程訓練；GitHub 資料更新或手動執行亦可觸發。排程可能延遲。網站本機樣本不會自動上傳。</p><p>候選模型與報告依執行版本保存90天（受 GitHub 設定限制）。正式 AI 權重0%。</p><label>匯入 lifecycle.json<input type="file" accept=".json,application/json"></label><p role="status">等待模型版本報告</p><div data-lifecycle></div>';blendPanel.after(lifecycle);lifecycle.querySelector('input').onchange=async e=>{const f=e.target.files[0];if(!f)return;const status=lifecycle.querySelector('[role=status]'),body=lifecycle.querySelector('[data-lifecycle]');body.replaceChildren();try{if(f.size>1000000)throw Error('檔案過大');const r=JSON.parse(await f.text());if(r.version!=='4.8'||r.operational_weight!==0||!['sunrise','sunset'].every(p=>r.models?.[p]?.operational_approved===false&&['research_candidate','not_qualified'].includes(r.models[p].status)))throw Error('報告格式不符');const line=s=>{const p=document.createElement('p');p.textContent=s;body.append(p);};line('執行版本 '+String(r.run_id??'本機')+' / '+String(r.run_attempt??'1'));line('產生時間 '+String(r.generated_at??'未知'));for(const p of ['sunrise','sunset']){const m=r.models[p];line((p==='sunrise'?'晨間':'黃昏')+'｜'+(m.status==='research_candidate'?'研究候選':'未達研究門檻')+'｜MAE '+(Number.isFinite(m.mae)?m.mae.toFixed(3):'—')+'｜基準 '+(Number.isFinite(m.baseline_mae)?m.baseline_mae.toFixed(3):'—'));}status.textContent='已載入版本報告，來源未獨立驗證；未啟用模型';}catch(err){status.textContent='讀取失敗：'+err.message;}finally{e.target.value='';}};
async function latestSatellite(){
 const stamp=Date.now(),opts={cache:'no-store',signal:AbortSignal.timeout(20000)};
 try{const r=await fetch('https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0030-002.jpg?t='+stamp,opts);if(!r.ok)throw Error('HTTP '+r.status);const blob=await r.blob();if(blob.size>10000000||!blob.type.startsWith('image/'))throw Error('Invalid image');return {blob,source:'CWA 官方即時端點',updated:r.headers.get('Last-Modified'),downloaded:null};}catch{}
 const [r,m]=await Promise.all([fetch('./satellite/O-B0030-002.jpg?t='+stamp,opts),fetch('./satellite/O-B0030-002.json?t='+stamp,opts).catch(()=>null)]);
 if(!r.ok)throw Error('衛星 HTTP '+r.status);const meta=m?.ok?await m.json().catch(()=>({})):{};return {blob:await r.blob(),source:'網站備援快照',updated:meta.source_last_modified||null,downloaded:meta.downloaded_at||null};
}
const satAI=document.createElement('details');satAI.style.cssText='margin:12px 0;padding:12px;border:1px solid #64748b;border-radius:8px';satAI.innerHTML='<summary>V4.4 衛星影像特徵分析（實驗）</summary><p>CWA 東亞紅外線色調強化 JPG：分析原圖色階，不代表雲量、雲頂溫度或地理定位。未確認觀測時間，不與歷史照片自動配對。</p><button type="button" data-scan>分析最新衛星快照</button><p data-sat-status role="status"></p><canvas data-sat-preview style="width:100%;max-width:640px;height:auto" hidden></canvas><div data-sat-results></div><button type="button" data-sat-export disabled>匯出衛星特徵 JSON</button>';aiPanel.after(satAI);const satStatus=satAI.querySelector('[data-sat-status]'),satPreview=satAI.querySelector('canvas'),satExport=satAI.querySelector('[data-sat-export]');let satFeatures=null;
function satellitePixelStats(p,w,x0,y0,x1,y1){let n=0,sum=0,sum2=0,bright=0,dark=0,chromatic=0,edge=0,edges=0;const bins=Array(8).fill(0);const lum=i=>.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=(y*w+x)*4;if(p[i+3]<128)continue;const l=lum(i),max=Math.max(p[i],p[i+1],p[i+2]),min=Math.min(p[i],p[i+1],p[i+2]);n++;sum+=l;sum2+=l*l;bins[Math.min(7,Math.floor(l/32))]++;if(l>=192)bright++;if(l<64)dark++;if(max-min>=40)chromatic++;if(x>x0&&p[i-1]>=128){edge+=Math.abs(l-lum(i-4));edges++;}if(y>y0&&p[i-w*4+3]>=128){edge+=Math.abs(l-lum(i-w*4));edges++;}}const round=v=>Math.round(v*100)/100,pct=v=>n?round(100*v/n):null;return {pixels:n,mean_luma:n?round(sum/n):null,luma_std:n?round(Math.sqrt(Math.max(0,sum2/n-(sum/n)**2))):null,bright_pct:pct(bright),dark_pct:pct(dark),chromatic_pct:pct(chromatic),mean_neighbor_difference:edges?round(edge/edges):null,luma_histogram:bins.map(pct)};}
satAI.querySelector('[data-scan]').onclick=async()=>{const btn=satAI.querySelector('[data-scan]');btn.disabled=true;satExport.disabled=true;satFeatures=null;satPreview.hidden=true;satAI.querySelector('[data-sat-results]').replaceChildren();satStatus.textContent='讀取衛星快照…';try{const snap=await latestSatellite(),bitmap=await createImageBitmap(snap.blob);const scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height));satPreview.width=Math.max(1,Math.round(bitmap.width*scale));satPreview.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=satPreview.getContext('2d');ctx.drawImage(bitmap,0,0,satPreview.width,satPreview.height);bitmap.close();const w=satPreview.width,h=satPreview.height,p=ctx.getImageData(0,0,w,h).data;const regions=[];for(let y=0;y<3;y++)for(let x=0;x<3;x++){regions.push({row:y+1,column:x+1,...satellitePixelStats(p,w,Math.floor(x*w/3),Math.floor(y*h/3),Math.floor((x+1)*w/3),Math.floor((y+1)*h/3))});}satFeatures={schema_version:1,source:'CWA O-B0030-002 enhanced infrared JPEG',method:'image-space-luma-rgb-v1',observation_at:null,source_last_modified:snap.updated,downloaded_at:snap.downloaded,delivery_source:snap.source,analyzed_at:new Date().toISOString(),image_width:w,image_height:h,geolocation_verified:false,whole_image:satellitePixelStats(p,w,0,0,w,h),regions};const f=satFeatures.whole_image;const result=satAI.querySelector('[data-sat-results]');const summary=document.createElement('p');summary.textContent='全圖亮度 '+f.mean_luma+'/255｜高亮 '+f.bright_pct+'%｜暗色 '+f.dark_pct+'%｜彩色 '+f.chromatic_pct+'%｜亮度標準差 '+f.luma_std+'｜紋理差 '+f.mean_neighbor_difference;result.append(summary);const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px';for(const r of regions){const cell=document.createElement('div');cell.style.cssText='border:1px solid #64748b;padding:5px;font-size:12px';cell.textContent='區 '+r.row+'-'+r.column+'｜高亮 '+r.bright_pct+'%｜亮度 '+r.mean_luma;grid.append(cell);}result.append(grid);ctx.strokeStyle='#fff';ctx.lineWidth=1;for(let i=1;i<3;i++){ctx.beginPath();ctx.moveTo(w*i/3,0);ctx.lineTo(w*i/3,h);ctx.moveTo(0,h*i/3);ctx.lineTo(w,h*i/3);ctx.stroke();}satPreview.hidden=false;satExport.disabled=false;const stamp=snap.updated||snap.downloaded,ms=Date.parse(stamp);satStatus.textContent='分析完成｜'+snap.source+'｜'+(Number.isFinite(ms)?(snap.updated?'來源更新：':'快照下載：')+new Date(ms).toLocaleString('sv-SE',{timeZone:'Asia/Taipei'})+(Date.now()-ms>3600000?'（超過1小時，可能過期）':''):'來源時間未確認')+'｜非觀測時間，不供預測融合';}catch(e){satStatus.textContent='衛星分析失敗：'+e.message;}finally{btn.disabled=false;}};
satExport.onclick=()=>{if(!satFeatures)return;const url=URL.createObjectURL(new Blob([JSON.stringify(satFeatures,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='firecloud-satellite-features.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
map.on('click',e=>inspect(e.latlng));
function parseGps(value){
 const m=String(value).trim().match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[,，]\s*|\s+)([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/);
 if(!m)return null;const lat=Number(m[1]),lon=Number(m[2]);
 return lat>=21.1&&lat<=27.1&&lon>=117.4&&lon<=123?{lat,lon}:null;
}
gps.addEventListener('submit',async e=>{
 e.preventDefault();const p=parseGps(gpsInput.value);
 if(!p){gpsStatus.textContent='請輸入預報範圍內的十進位緯度、經度，例如 24.1477, 120.6736';return;}
 const ll=L.latLng(p.lat,p.lon);gpsStatus.textContent='已定位：'+p.lat.toFixed(5)+', '+p.lon.toFixed(5);
 map.setView(ll,Math.max(map.getZoom(),10));map.fire('click',{latlng:ll});
 if(!data&&!busy)await load();
});
const forecastKey='firecloud-forecast-v3:'+JSON.stringify([points,fields]);const cooldownKey='firecloud-api-cooldown';let cooldown=0;try{cooldown=Number(localStorage.getItem(cooldownKey))||0;if(!Number.isFinite(cooldown)||cooldown>Date.now()+86400000){cooldown=0;localStorage.removeItem(cooldownKey);}if(!Number.isFinite(cooldown)||cooldown>Date.now()+86400000||cooldown<Date.now()){cooldown=0;localStorage.removeItem(cooldownKey);}if(!Number.isFinite(cooldown)||cooldown>Date.now()+86400000||cooldown<0){cooldown=0;localStorage.removeItem(cooldownKey);}const saved=JSON.parse(localStorage.getItem(forecastKey)||'null');if(saved&&Array.isArray(saved.data)&&saved.data.length===points.length&&Number.isFinite(saved.fetched)&&Date.now()-saved.fetched<86400000&&saved.data.every(d=>d&&d.hourly&&d.daily)){data=saved.data;fetched=saved.fetched;}}catch{}const stationLayer=L.layerGroup().addTo(map);
async function showStationFallback(){
 stationLayer.clearLayers();
 try{const r=await fetch('./weather/cwa.json',{cache:'no-cache',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('CWA 快照未發布');const j=await r.json();const n=(j.stations||[]).filter(s=>{const age=Date.now()-Date.parse(s.observed_at);return Number.isFinite(age)&&age>=-600000&&age<=10800000&&Number.isFinite(s.lat)&&Number.isFinite(s.lon);}).length;
 statusEl.textContent+='｜CWA 即時觀測 '+n+' 站可用，但非預報；暫不顯示熱力圖，等待共用預報更新。';
 }catch{statusEl.textContent+='｜CWA 備援暫不可用';}
}
async function refreshCooldownLabel(){
 try{const r=await fetch('./weather/forecast-status.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('status unavailable');const j=await r.json(),t=Date.parse(j.next_eligible_at);cooldownLabel.textContent='｜'+(Number.isFinite(t)&&t>Date.now()?'API 冷卻至：'+new Date(t).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'API 冷卻已結束／等待排程');}catch{cooldownLabel.textContent='｜API 冷卻時間尚未同步';}
}
const cooldownLabel=document.createElement('span');statusEl.after(cooldownLabel);cooldownLabel.style.cssText='font-size:inherit;color:inherit';refreshCooldownLabel();setInterval(refreshCooldownLabel,60000);

// V1.8.2 read-only resource dashboard; no provider requests.
const quotaPanel=document.createElement('details');
quotaPanel.style.cssText='margin:12px 0;padding:12px;border:1px solid #64748b;border-radius:8px';
quotaPanel.innerHTML='<summary>V1.8.5 免費額度及容量管理</summary><p>全站共用預報估算預算與 D1 容量快照，非供應商帳單或即時額度。</p><button type="button" data-refresh>更新資源狀態</button><p data-quota-message role="status"></p><div data-quota-body></div>';
note.before(quotaPanel);
const quotaBody=quotaPanel.querySelector('[data-quota-body]'),quotaMessage=quotaPanel.querySelector('[data-quota-message]');
const quotaTime=v=>v!=null&&Number.isFinite(typeof v==='number'?v:Date.parse(v))?new Date(v).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'無資料';
const quotaNumber=v=>Number.isFinite(v)&&v>=0;
function quotaMetrics(j){
 return [['Open-Meteo 每日估算用量',j.estimated_openmeteo_units,j.estimated_daily_budget,false],['D1 資料庫容量',j.database_bytes,j.database_guard_bytes,true],['歷史預報封存容量',j.archive?.bytes,j.archive_guard_bytes,true]].map(([label,value,limit,bytes])=>({label,value,limit,bytes,ratio:quotaNumber(value)&&quotaNumber(limit)&&limit>0?value/limit:null}));
}
function renderQuota(j,s){
 quotaBody.replaceChildren();
 const fmt=(v,b)=>quotaNumber(v)?(b?(v/1000000).toFixed(2)+' MB':v.toLocaleString('zh-TW')):'無資料';
 for(const m of quotaMetrics(j)){
  const row=document.createElement('div');row.style.cssText='margin:12px 0';
  const label=document.createElement('div');label.textContent=m.label+'：'+fmt(m.value,m.bytes)+' / '+fmt(m.limit,m.bytes)+(m.ratio===null?'':'（'+(m.ratio*100).toFixed(1)+'%）');
  row.append(label);
  if(m.ratio!==null){const bar=document.createElement('progress');bar.max=1;bar.value=Math.min(1,m.ratio);bar.style.cssText='width:100%;accent-color:'+(m.ratio>=.9?'#ef4444':m.ratio>=.75?'#f59e0b':'#22c55e');bar.setAttribute('aria-label',m.label);row.append(bar);}
  quotaBody.append(row);
 }
 const t=Date.parse(s?.next_eligible_at);
 const entries=[['API 冷卻時間',!s?'尚未同步':Number.isFinite(t)?quotaTime(t)+(t>Date.now()?'（冷卻中）':'（已結束／等待排程）'):'無已知冷卻時間'],['下次更新估算單位',fmt(j.estimated_next_refresh_units,false)],['預算統計日（UTC）',j.utc_day||'無資料'],['歷史封存數量',fmt(j.archive?.snapshots,false)],['最早封存時間',quotaTime(j.archive?.earliest)],['最新封存時間',quotaTime(j.archive?.latest)],['容量快照時間',quotaTime(j.updated_at)],['冷卻快照時間',quotaTime(s?.updated_at)],['管理狀態',({checked:'已檢查',reserved:'已預留更新預算',storage_guard:'容量保護：暫停更新',daily_budget_guard:'每日預算保護：暫停更新'})[j.reason]||'未知']];
 for(const [k,v] of entries){const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;padding:5px 0;border-bottom:1px solid #64748b44';const a=document.createElement('span'),b=document.createElement('span');a.textContent=k;b.textContent=v;row.append(a,b);quotaBody.append(row);}
 const trend=document.createElement('details');trend.style.cssText='margin-top:12px;padding:8px;border:1px solid #64748b;border-radius:6px';trend.open=true;
 const trendTitle=document.createElement('summary');trendTitle.textContent='V1.8.4 容量預警及剩餘天數';trend.append(trendTitle);
 for(const [key,label] of [['database','D1 資料庫'],['archive','歷史預報封存']]){
  const m=j.capacity?.[key];const section=document.createElement('div');section.style.cssText='margin:10px 0';
  const title=document.createElement('b');title.textContent=label;section.append(title);
  const growth=m?.growth_bytes_per_day,days=m?.remaining_days;
  const entries=[['剩餘安全容量',fmt(m?.remaining_bytes,true)],['每日淨成長量',Number.isFinite(growth)?(growth/1000000).toFixed(3)+' MB／日':'累積資料中'],['預估剩餘天數',Number.isFinite(days)?days.toFixed(1)+' 天':Number.isFinite(growth)&&growth<=0?'未呈正成長，無法估算':'累積資料中'],['統計樣本',fmt(m?.sample_count,false)],['實測跨度',Number.isFinite(m?.span_days)?m.span_days.toFixed(2)+' 天':'無資料'],['容量警告',({normal:'正常',warning:'預警（75%以上或剩餘7天內）',critical:'高警戒（90%以上）',limit:'已達安全上限',unknown:'未知'})[m?.warning]||'等待同步']];
  for(const [k,v] of entries){const p=document.createElement('div');p.textContent=k+'：'+v;if(k==='容量警告'&&['warning','critical','limit'].includes(m?.warning))p.style.color='#f59e0b';section.append(p);}trend.append(section);
 }
 const explanation=document.createElement('p');explanation.textContent='最近14天實測淨成長推估，非官方額度或保證；D1 安全門檻350 MB，封存100 MB，預報另預留24 MB。';trend.append(explanation);quotaBody.append(trend);
 const audit=document.createElement('details');const auditTitle=document.createElement('summary');auditTitle.textContent='V1.8.5 免費額度整合檢查';audit.append(auditTitle);
 for(const line of ['Open-Meteo：非商業免費 API 每日10,000、每小時5,000、每分鐘600；本站僅統計共用預報估算，非官方用量。','D1 Free：單庫500 MB、帳戶5 GB、每日讀取500萬列／寫入10萬列；帳戶實際讀寫量未取得。','Workers Free：每日100,000請求；帳戶實際請求及 CPU 用量未取得。','GitHub Free 私有庫：每月2,000分鐘；帳戶實際用量未取得。','本機直接歷史 API 已停用；實況仍可儲存，中央管理配對另有獨立預算。']){const p=document.createElement('p');p.textContent=line;audit.append(p);}quotaBody.append(audit);
 const plan=j.retention;
 const preview=document.createElement('details');preview.style.cssText='margin-top:12px;padding:8px;border:1px solid #64748b;border-radius:6px';
 const heading=document.createElement('summary');heading.textContent='V1.8.3 歷史資料清理預覽（唯讀）';preview.append(heading);
 const lines=plan?[['清理模式','僅預覽，禁止刪除'],['容量警戒',({normal:'正常',warning:'預警',critical:'接近上限',unknown:'未知'})[plan.pressure]||'未知'],['安全檢查',plan.blocked?'已阻擋／'+(plan.reason||'資料異常'):'通過'],['保護實況樣本',fmt(plan.reports_protected,false)],['保護預報封存',fmt(plan.archive_protected,false)],['可審核封存數量',fmt(plan.archive_candidates,false)],['候選資料大小（非實際釋放容量）',fmt(plan.archive_candidate_bytes,true)],['最早候選時間',quotaTime(plan.oldest_candidate)],['超過30天 CWA 實況（不列入刪除）',fmt(plan.cwa_older_rows,false)]]:[['狀態','等待後端清理預覽同步']];
 for(const [k,v] of lines){const p=document.createElement('p');p.textContent=k+'：'+v;preview.append(p);}quotaBody.append(preview);
 const age=Date.now()-Date.parse(j.updated_at);quotaMessage.textContent=Number.isFinite(age)&&age>=-600000&&age<=3*3600000?'已載入正式資源快照（容量為檢查當時數值）':'資源快照可能過期，請勿視為目前用量';
}
let quotaBusy=false;
async function refreshQuota(){
 if(quotaBusy)return;quotaBusy=true;const btn=quotaPanel.querySelector('[data-refresh]');btn.disabled=true;quotaMessage.textContent='讀取資源狀態…';
 try{const read=async path=>{const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};const [j,s]=await Promise.all([read('./weather/quota-status.json'),read('./weather/forecast-status.json').catch(()=>null)]);if(!j||typeof j!=='object'||!j.archive)throw Error('格式不符');renderQuota(j,s);}catch(e){quotaBody.replaceChildren();quotaMessage.textContent='資源狀態尚未同步：'+e.message;}finally{quotaBusy=false;btn.disabled=false;}
}
quotaPanel.querySelector('[data-refresh]').onclick=refreshQuota;
quotaPanel.addEventListener('toggle',()=>{if(quotaPanel.open)refreshQuota();});
setInterval(()=>{if(quotaPanel.open)refreshQuota();},60000);
function validSharedForecast(j,now){
 return !!(j&&JSON.stringify(j.points)===JSON.stringify(points)&&Array.isArray(j.data)&&j.data.length===points.length&&Number.isFinite(j.fetched)&&now-j.fetched<86400000&&j.fetched<=now+600000&&j.data.every(d=>Array.isArray(d?.hourly?.time)&&d.hourly.time.length&&fields.every(f=>Array.isArray(d.hourly[f])&&d.hourly[f].length===d.hourly.time.length)&&Array.isArray(d.daily?.sunrise)&&Array.isArray(d.daily?.sunset)));
}
async function load(){if(busy)return;busy=true;button.disabled=true;statusEl.textContent='讀取全站共用預報快取…';
 try{
 await loadFusionStations();
 let j=null,source='',errors=[];
 for(const name of ['forecast.json','forecast-previous.json']){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{const r=await fetch('./weather/'+name,{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error('HTTP '+r.status);const candidate=await r.json();if(!validSharedForecast(candidate,Date.now()))throw Error('過期或格式不符');j=candidate;source=name;break;}catch(e){errors.push(name+': '+e.message);}finally{clearTimeout(timer);}
 }
 if(!j)throw Error(errors.join('；'));
 data=j.data;fetched=j.fetched;stationLayer.clearLayers();try{localStorage.setItem(forecastKey,JSON.stringify({data,fetched}));}catch{}
 render();statusEl.textContent+='｜'+(source==='forecast.json'?'全站共用快取':'全站上一份有效預報')+(Date.now()-fetched>21600000?'（超過6小時，等待更新）':'');
 }catch(e){if(data&&validSharedForecast({points,data,fetched},Date.now())){stationLayer.clearLayers();render();statusEl.textContent+='｜使用本機舊快取（非全站共用）';}else{data=null;latest=[];heat([]);rays.clearLayers();layer.clearLayers();map.closePopup();if(selected)inspect(selected);statusEl.textContent='預報暫不可用：'+e.message;await showStationFallback();}}
 finally{busy=false;button.disabled=false;refreshCooldownLabel();}
}
setInterval(()=>{if(!document.hidden&&(!data||Date.now()-fetched>21600000))load();},300000);

for(const el of [color,opacity,smooth,shade])el.addEventListener('change',()=>{saveSettings();updateLegend();render();});date.addEventListener('change',render);period.addEventListener('change',render);button.addEventListener('click',load);load();
}
