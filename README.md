# Taiwan FireCloud AI — V1.0 starter

手機優先的台灣晨昏火燒雲預測平台起始專案。

## V1.0 固定規格
- 台灣範圍，目標網格解析度 3 km（網格目前是設定值；正式網格需用可信任的台灣陸域邊界與投影座標產生）
- 未來 24 小時
- 晨間與黃昏兩個預測時段
- CWA 開放資料為主；GFS / ECMWF 為輔（需自行設定合法資料來源及授權）
- Python + LightGBM 訓練；Cloudflare Workers + D1 提供 API
- GitHub Actions 排程擷取及訓練

> 重要：這是可開始開發的工程骨架，不是已完成校準的預報產品。沒有足夠且有品質標記的歷史觀測標籤前，不會輸出假造的「真實機率」。訓練腳本會在資料不足時停止。

## 1. 本機啟動資料擷取
Python 3.11+

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

設定環境變數（不要把金鑰寫入程式碼或 commit）：

```bash
# PowerShell
$env:CWA_API_KEY="你的新 CWA API 金鑰"
$env:CWA_DATASET_IDS="O-A0001-001,F-C0032-001"
python -m backend.cwa.fetch
```

CWA 資料集 ID 可依你在中央氣象署開放資料平台實際申請/可用資料調整。程式會保存原始 JSON，避免因資料格式變動而遺失原始資料。

## 2. GitHub Actions Secrets
Repository → Settings → Secrets and variables → Actions → New repository secret：

- `CWA_API_KEY`：重新產生的 CWA 金鑰（不要再使用曾貼在聊天中的舊金鑰）
- `CWA_DATASET_IDS`：可選，例如 `O-A0001-001,F-C0032-001`

## 3. Cloudflare
在 Cloudflare 建立 D1 database，執行 `database/schema.sql`，並設定 Worker binding：
- D1 binding 名稱：`DB`
- Worker secret：`CWA_API_KEY`（僅當 Worker 需要呼叫 CWA；建議由 GitHub Actions 擷取，Worker 不直接持有 CWA 金鑰）

更新 `workers/api/wrangler.toml` 的 `database_id` 後部署。

## 4. 模型訓練資料契約
`ai/training/train.py` 預期輸入 `data/training_examples.csv`，至少包含：
- `event_time`：ISO 8601 時間
- `target`：0/1，經人工或可靠規則確認的火燒雲標籤
- `label_quality`：標籤品質，建議 `verified` 才納入正式訓練
- 特徵欄位：見 `ai/features.py`

照片回報、GPS、觀測者評分不能直接當作客觀真值；需先做審核、品質分級、時間/位置匹配。訓練使用時間排序切分，避免隨機切分造成時間洩漏。

成功訓練後輸出 `artifacts/firecloud_model.joblib` 與 `artifacts/model_metrics.json`。正式模型部署需經驗證門檻；V1.0 workflow 只產生 artifact，不會未經審核自動覆蓋正式模型。

## 5. GitHub Actions 免費額度
排程預設每 6 小時擷取、每週訓練。Private repository 的 Actions 使用量受帳號方案分鐘數限制；請監控用量，避免超出免費額度。Cloudflare / GitHub 免費方案的額度可能調整，請以服務商當前方案為準。

## 6. 開發順序
1. 確認 CWA 資料集 ID、欄位與更新頻率。
2. 完成資料落地與 D1 ingestion。
3. 建立台灣 3 km 陸域網格、地形/海拔/遮蔽特徵。
4. 收集晨昏實況標籤，建立訓練集。
5. LightGBM 時序驗證、機率校準、模型版本與回滾。
6. 發布經驗證的模型，產生 24 小時晨昏預測。
7. 地圖熱力圖、GPS 回報與照片審核流程。
