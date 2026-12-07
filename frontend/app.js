// Static preview: no API or database required.
const statusEl = document.getElementById('status');
const period = document.getElementById('period');
const date = document.getElementById('validAt');
const button = document.getElementById('load');
document.querySelector('.tag').textContent = 'V1.3 · PREVIEW';
document.querySelector('label:has(#validAt)').firstChild.textContent = '有效時間（台灣時間）';
button.textContent = '更新地圖預覽';
date.value = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date()).replace(' ','T');
function status(){statusEl.textContent = (period.value==='sunrise'?'晨間':'黃昏')+'｜介面預覽模式：目前沒有正式火燒雲預測資料。地圖標記為城市參考位置，非氣象測站或預測結果。';}
status();
if(typeof L === 'undefined'){statusEl.textContent='地圖元件載入失敗，請重新整理或檢查網路。';button.disabled=true;}else{
const map=L.map('map').setView([23.7,120.9],7);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:18}).addTo(map);
const cities=[['台北',25.04,121.56],['新竹',24.8,120.97],['台中',24.15,120.67],['嘉義',23.48,120.45],['台南',22.99,120.21],['高雄',22.63,120.3],['屏東',22.67,120.49],['宜蘭',24.75,121.75],['花蓮',23.98,121.61],['台東',22.76,121.15],['澎湖',23.57,119.58],['金門',24.43,118.32],['馬祖',26.16,119.95]];
const layer=L.layerGroup().addTo(map);
function render(){status();layer.clearLayers();for(const [name,lat,lon] of cities){L.circleMarker([lat,lon],{radius:7,color:'#fff',weight:1,fillColor:period.value==='sunrise'?'#ffd17a':'#ff895c',fillOpacity:.9}).bindPopup(name+'<br>城市參考位置<br>火燒雲預測：尚無資料').addTo(layer);}}
L.control.layers({}, {'城市參考位置':layer}).addTo(map);
button.addEventListener('click',render);period.addEventListener('change',render);date.addEventListener('change',status);render();
}
