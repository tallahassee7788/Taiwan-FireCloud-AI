const map = L.map('map', { zoomControl: true }).setView([23.7, 120.9], 7);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors', maxZoom: 18
}).addTo(map);
let forecastLayer = L.layerGroup().addTo(map);
const statusEl = document.getElementById('status');
const apiBase = ''; // Set to your deployed Worker URL if frontend and API use different origins.

function localDateToIso(value) {
  if (!value) return '';
  return new Date(value).toISOString();
}
document.getElementById('load').addEventListener('click', async () => {
  const validAt = localDateToIso(document.getElementById('validAt').value);
  const period = document.getElementById('period').value;
  if (!validAt) { statusEl.textContent = '請先選擇有效時間。'; return; }
  statusEl.textContent = '正在讀取預測資料…';
  try {
    const response = await fetch(`${apiBase}/api/forecast?valid_at=${encodeURIComponent(validAt)}&period=${period}`);
    if (!response.ok) throw new Error(`API ${response.status}`);
    const payload = await response.json();
    forecastLayer.clearLayers();
    for (const p of (payload.data || [])) {
      if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude) ||
          !Number.isFinite(p.probability)) continue;
      const pct = Math.round(p.probability * 100);
      L.circle([p.latitude, p.longitude], {
        radius: 1800, color: '#ff9b62', weight: 1,
        fillColor: '#ff9b62', fillOpacity: Math.max(.12, Math.min(.75, p.probability))
      }).bindPopup(`${p.grid_id}<br>模型：${p.model_version}<br>基準分數：${pct}%`)
        .addTo(forecastLayer);
    }
    statusEl.textContent = payload.count
      ? `載入 ${payload.count} 個網格；顯示值仍須依模型校準狀態解讀。`
      : '這個有效時間目前沒有已發布的預測資料。';
  } catch (err) {
    statusEl.textContent = `尚未取得預測：${err.message}。請先部署 API 並發布有效預測資料。`;
  }
});
