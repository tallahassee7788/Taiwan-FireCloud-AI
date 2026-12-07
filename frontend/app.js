// V1.4 experimental non-commercial weather forecast preview.
const statusEl=document.getElementById('status'), period=document.getElementById('period'), date=document.getElementById('validAt'), button=document.getElementById('load');
document.querySelector('.tag').textContent='V1.5 · EXPERIMENTAL';
document.querySelector('.hero p:not(.eyebrow)').textContent='真實數值天氣預報｜晨昏火燒雲潛勢指數（非機率）';
date.parentElement.hidden=true;
button.textContent='取得氣象預報';
const note=document.querySelector('.footnote');
note.innerHTML='<b>資料與限制</b><p>氣象來源：<a style="color:#ffb487" href="https://open-meteo.com/">Open-Meteo</a> 自動選模，非商業測試。約 20–30 km 取樣，以距離加權連續插值顯示，近海亦可能著色；非 3 km 原生預報。透明可能為零值或無資料。指數為未校準的經驗公式，未納入遠方地平線遮蔽、地形或 CWA 觀測修正。</p>';
const legend=document.createElement('div');legend.style.cssText='margin-top:12px;font-size:12px';legend.innerHTML='<div style="height:12px;border-radius:6px;background:linear-gradient(90deg,rgba(220,0,0,0),rgba(220,0,0,1))"></div><div style="display:flex;justify-content:space-between"><span>0 低</span><span>50</span><span>100 高</span></div>';statusEl.after(legend);
if(typeof L==='undefined'){statusEl.textContent='地圖元件載入失敗';button.disabled=true;}else{
const map=L.map('map').setView([23.7,120.8],7);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:18}).addTo(map);
const layer=L.layerGroup().addTo(map);
const bounds=L.latLngBounds([21.75,117.95],[26.5,122.25]);map.fitBounds(bounds);
const canvas=document.createElement('canvas');canvas.width=520;canvas.height=580;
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
 for(const p of samples){const d=Math.hypot(ll.lat-p.lat,(ll.lng-p.lon)*.91);nearest=Math.min(nearest,d);if(d>.55)continue;const k=Math.exp(-d*d/.035);sum+=k*p.s;w+=k;}
 if(!w||nearest>.30)continue;
 const a=Math.min(1,Math.max(0,(.30-nearest)/.12))*sum/w/100;
 const i=(y*canvas.width+x)*4;image.data[i]=220;image.data[i+1]=0;image.data[i+2]=0;image.data[i+3]=Math.round(255*a);
 }}
 ctx.putImageData(image,0,0);overlay=L.imageOverlay(canvas.toDataURL(),bounds,{opacity:1,interactive:false}).addTo(map);
}

const points=[];
for(const [lat,west,east] of [[25.1,121.45,121.85],[24.85,121.05,121.85],[24.6,120.85,121.65],[24.35,120.65,121.65],[24.1,120.45,121.65],[23.85,120.35,121.45],[23.6,120.25,121.35],[23.35,120.15,121.35],[23.1,120.15,121.15],[22.85,120.25,121.05],[22.6,120.35,120.85],[22.35,120.55,120.85],[22.05,120.75,120.85]]){for(let lon=west;lon<=east+.001;lon+=.25)points.push([lat,+lon.toFixed(3)]);}
points.push([23.57,119.58],[23.65,119.60],[23.37,119.50],[24.43,118.32],[24.46,118.42],[24.43,118.24],[26.16,119.95],[26.22,120.00],[26.37,120.49],[22.67,121.48],[22.04,121.55],[22.34,120.37],[25.18,122.08],[21.90,120.85],[25.28,121.55]);
const fields=['cloud_cover_low','cloud_cover_mid','cloud_cover_high','visibility','precipitation','relative_humidity_2m'];
const clamp=x=>Math.max(0,Math.min(1,x));
function score(v){const [lo,mid,hi,vis,rain,rh]=v;const cloud=1-Math.abs(clamp((hi+.65*mid)/100)-.55)/.55;return Math.round(100*clamp(cloud)*Math.pow(1-lo/100,1.4)*(.35+.65*clamp(vis/20000))*Math.exp(-rain)*(.8+.2*(1-rh/100)));}
const colors=['#64748b','#3b82f6','#22c55e','#eab308','#f97316','#dc2626'];
let data=null, fetched=0, busy=false;
function render(){layer.clearLayers();if(!data)return;let count=0;const samples=[];const now=Date.now();for(let i=0;i<data.length;i++){const d=data[i], events=d.daily?.[period.value]||[];const event=events.find(t=>{const ms=Date.parse(t+'+08:00');return ms>=now&&ms<=now+86400000;});if(!event)continue;const ms=Date.parse(event+'+08:00');const times=d.hourly?.time||[];let k=-1,best=Infinity;times.forEach((t,j)=>{const diff=Math.abs(Date.parse(t+'+08:00')-ms);if(diff<best){best=diff;k=j;}});if(k<0||best>3600000)continue;const v=fields.map(f=>d.hourly[f]?.[k]);if(!v.every(Number.isFinite)||[v[0],v[1],v[2],v[5]].some(x=>x<0||x>100)||v[3]<0||v[4]<0)continue;const s=score(v),c=colors[Math.min(5,Math.floor(s/20))];const [lat,lon]=points[i];samples.push({lat,lon,s});L.circleMarker([lat,lon],{radius:9,stroke:false,fillOpacity:0}).bindPopup('潛勢指數：'+s+' / 100（非機率）<br>日出／日落：'+event.replace('T',' ')+'<br>低／中／高雲：'+v.slice(0,3).join(' / ')+' %<br>能見度：'+(v[3]/1000).toFixed(1)+' km<br>降水：'+v[4]+' mm<br>濕度：'+v[5]+' %').addTo(layer);count++;}heat(samples);statusEl.textContent=(period.value==='sunrise'?'晨間':'黃昏')+'｜未來24小時有效取樣 '+count+'/'+points.length+' 點｜資料取得：'+new Date(fetched).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'｜實驗指數，非機率';}
async function load(){if(busy)return;if(data&&Date.now()-fetched<3600000){render();return;}busy=true;button.disabled=true;statusEl.textContent='正在取得真實氣象資料…';try{const out=[];for(let i=0;i<points.length;i+=20){const p=points.slice(i,i+20);const q=new URLSearchParams({latitude:p.map(x=>x[0]).join(','),longitude:p.map(x=>x[1]).join(','),hourly:fields.join(','),daily:'sunrise,sunset',timezone:'Asia/Taipei',forecast_days:'2'});const res=await fetch('https://api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(25000)});if(!res.ok)throw Error('氣象服務 HTTP '+res.status);const raw=await res.json();const a=Array.isArray(raw)?raw:[raw];if(a.length!==p.length)throw Error('氣象資料點數不符');out.push(...a);}data=out;fetched=Date.now();render();}catch(e){layer.clearLayers();heat([]);statusEl.textContent='無法取得氣象資料：'+e.message+'。請稍後再試。';}finally{busy=false;button.disabled=false;}}
period.addEventListener('change',render);button.addEventListener('click',load);statusEl.textContent='請按「取得氣象預報」載入未來24小時晨昏氣象。';
}
