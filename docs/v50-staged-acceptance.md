# V5.0 分階段驗收

程式功能、系統整合、真實資料驗證分開報告，不以缺少實況樣本阻擋可獨立執行的測試。不得將模擬結果當成真實資料證據，不變更既有正式發布門檻。

| 功能 | 程式功能證據 | 系統整合證據 | 真實資料證據 |
|---|---|---|---|
| 300 km 正式遮蔽 | 幾何、邊界、缺值測試 | 網格與評分連接 | 真實路徑 |
| 雙模型 | 權重、缺值、備援 | 同網格與時間融合 | 最新獨立預報 |
| 衛星光流 | 合成位移測試 | 影格讀寫及評分 | 真實影格 |
| 歷史衛星 | 時間排序及缺漏測試 | 24h 查詢及融合 | 有效歷史 |
| 歷史回測 | 時間及防洩漏測試 | 封存配對 | 真實預報及實況 |
| AI 配對 | 50km 排除與分級邊界 | D1 配對流程 | 合格前瞻配對 |
| LightGBM | 訓練及不足樣本拒絕 | 模型產物與載入 | 留出驗證 |
| 持續學習 | 更新及回退測試 | 版本與回退流程 | 真實模型升級證據 |
| 自動更新 | 排程、額度、429、鎖定 | Worker 與快取 | 真實排程成功 |

每階段獨立列出 PASS / FAIL / BLOCKED / NOT RUN，附測試或日誌證據；缺少資料標 BLOCKED，不計 PASS。既有 D1 壓縮、快照還原及配對回歸仍須保留證據。正式發布仍須通過既有完整門檻。保留 API 冷卻及預算，不修改正式版預測演算法。

## Mandatory durable AI learning retention

Weather snapshot eviction, D1 capacity cleanup and software upgrades must never delete the active or last-known-good trained model, its version manifest, or accepted training feature records. Store these independently of expiring weather snapshots, with durable backup, checksums, schema/version metadata, provenance, labels and spatial weights. Preserve accepted features before deleting their source snapshots; retain source evidence needed for audit according to policy. Validate restore after snapshot eviction and database rebuild, prediction equivalence, failed promotion rollback and backup integrity. Insufficient samples must retain the existing model. Do not claim permanent durability without verified backup and restore; fail closed if protected storage is unavailable. No lowering of training or promotion gates.

## V5.0 CWA fusion and warning upgrade (2026-12-18)
Restore O-A0001-001 hourly and O-A0003-001 every 10 minutes through server-side shared cache, subject to actual source cadence and quota. Deduplicate station IDs, reject invalid or stale observations, retain provenance and observation timestamps, use distance/elevation-aware local residual correction only where supported. CWA failure must not block ECMWF/GFS or page rendering. Verify real station count rather than assume 400+. ECMWF primary, GFS auxiliary; fetch only on new model availability within weighted API budgets, with single-flight locking and 429 backoff. Satellite every 30 minutes within existing windows; retain 300 km operational obstruction and optical flow; 500/800 km are research-only until independently validated. Recompute from cache without upstream requests on page refresh or acceptance tests. Preserve V5-only UI, GPS and solar direction line.
Compare A (ECMWF/GFS/satellite), B (A+CWA), C (B+LightGBM) using identical prospective archived forecasts, lead times and locations, date-grouped held-out observations and positive/negative labels; report sample counts, hit rate, false alarms, misses and score error. Promote only on verified improvement without weakening existing gates; preserve last-known-good model and durable features. Warnings must distinguish index from calibrated probability, show data freshness and confidence, suppress duplicate alerts, and degrade gracefully when inputs are missing. Test live ingestion, stale fallback, cache reuse, quota accounting, model rollback and deployment. No simulated evidence counted as live PASS.

## Small-sample learning policy (2026-12-18)
Separate experimental training from production promotion. Count eligible paired observations and independent date/event groups, not uploaded photos. Immediately audit existing D1 samples, preserve valid features and report rejection reasons. At 1–9 samples analyze residuals; at 10+ with diverse outcomes and sufficient independent groups permit regularized experimental bias correction; at 30+ permit constrained experimental LightGBM (small trees, strong regularization), only when grouped validation is feasible. These are experimental eligibility targets, not evidence of accuracy. Keep existing production promotion gates unchanged. Run candidates in shadow mode; compare A/B/C on date/event-grouped held-out data with no future leakage, report sample counts and uncertainty, and retain last-known-good model if evidence is insufficient. Check daily for newly eligible samples; skip unchanged datasets; reuse archived features without upstream weather requests. Persist candidate and accepted artifacts separately with checksums and rollback. Never label experimental training as production PASS. Implement and test alongside CWA fusion, shared cache, satellite and warning requirements above.


### V5.0 single heatmap: selected-date display and replay
- The existing V5 red heatmap remains a single visible map. A past selected Taiwan date reads the bounded, losslessly verified preview D1 archive first; if unavailable, the retained cache may be used only for the actual selected event's hourly values. The display may show an independent snapshot retained for up to 24 h, explicitly labelled expired/retained, never as fresh or a live warning. No extra provider request is permitted.
- Display-only original shared 300 km cloud obstruction proxy or validated fixed-height proxy may be shown where complete independent 300 km transmission is unavailable; the legend/status and location popup identify this limitation. Such points, historical replays and stale caches are excluded from official current-data score counts, model promotion and live forecast acceptance. A real zero score remains zero; absent data stays absent.
- Browser acceptance must exercise yesterday's selected Taiwan calendar date and verify one actual heatmap overlay if compatible stored inputs exist, otherwise record BLOCKED, never synthesize a heatmap. GPS/sounding/wind/cloud-sea remain unchanged.

### Model-publication gate (preview only)
- Use Open-Meteo's documented publication metadata, checked by the existing guarded hourly scheduler only, with a ten-minute settling interval. ECMWF IFS and GFS global components have independent generation keys; for Taiwan the GFS seamless global components are checked together. A generation already attempted is never requested again, even if only its publication or modification timestamp changed. Legacy untagged snapshots require metadata availability after their last acquisition/attempt. Ambiguous/missing/regressed metadata blocks that model, not the other. Metadata HTTP 429 observes the same backoff and never starts a forecast request. [Provider documentation](https://open-meteo.com/en/docs/model-updates).
- Request only updated models, accounting two weighted units per coordinate and model, within the existing 3000-unit D1 safety constraint. The previous complete model grid and its own acquisition timestamp are retained independently for up to six hours; incomplete updates do not overwrite the last good snapshot. Each row carries model-specific acquisition time, and stale auxiliary data cannot count as current dual-model evidence. Publication keys indicate eligibility, not exact run identity of the stitched forecast result. No metadata or forecast requests from acceptance; test using injected fixtures, then verify normal scheduled logs.
- Main branch, official model promotion, GPS, red single heatmap and historical replay remain unchanged.

### Cache-only V5 warning display
- Use the existing index threshold of 60, actual selected Taiwan date/period and a prospective 0–24 h target with a fresh independent model cache and complete independent 300 km screened path. Show the index /100 (not a probability), qualitative input support, oldest relevant model acquisition age, target and location. No warning for an expired/historical/shared-only snapshot or partial optical path; no guessed probability or AI promotion. A single inline warning is updated in place; local deduplication suppresses unchanged/minor repeats for the same date and period and retains at most eight recent event keys. Material category/location/index change may announce the updated event; no external notification or weather fetch. Test fixtures are offline only; real alert verification requires a qualifying current event.


## Incremental development and durable resume ledger (2026-12-19)
Use this existing document as the canonical resume index. Start each session here, then inspect the latest branch head and Actions run metadata. Read only failed step excerpts and changed files plus their transitive dependencies. Compare the evidence commit with HEAD; if dependency scope is unknown, invalidate the affected evidence conservatively. Never reuse live freshness evidence beyond its valid window. A historical PASS is not a current release PASS. Record each attempt here with commit, run/job URL, evidence scope, status, failure reason and next action; preserve earlier entries in Git history. Do not repeatedly retry BLOCKED external-data gates until relevant data or code changes. Use existing offline targeted tests first; no upstream requests, new schedules, production D1 writes or model promotion. Run the existing complete release gate once all blockers are resolved; do not bypass any required test. This is an operator/AI workflow policy, not an automated CI skip mechanism.

### Resume checkpoint — run 50459818700
Evidence commit: a0db5d976874cf980618e76e371d3dda3710f8d1.
[Acceptance job and logs](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50459818700/job/155696587721).
Historical step PASS: satellite decoder syntax, isolated Worker contract, CWA offline regression, scheduled refresh guard, storage policy, dawn replay regression, seasonal offshore regression, score regression, isolated deployment and browser acceptance. Offline priority fusion job PASS. These are scoped step results, not formal live capability passes.
Final release gate FAIL (exit 1); preserve the following actual blockers and required evidence:
| Capability | Actual | Required | Next action |
|---|---|---|---|
| cwaFusion | blocked-awaiting-real-matched-shadow-evidence | verified-prospective-cwa-pass | inspect newly matched shadow observations |
| opticalPath | blocked-incomplete-coverage | verified-runtime-pass | inspect missing offshore path cells and global model coverage |
| modelAgreement | conditional-score-comparison | verified-runtime-pass | inspect fresh independent model grid alignment |
| satellite | unknown | verified-runtime-pass | inspect latest existing collector logs |
| dec16 | real-baseline-replay-diagnostic | verified-backtest-pass | inspect independent archived forecast eligibility |
| aiPairing | blocked-no-real-pairs | verified-real-pairing-pass | inspect new eligible pairs |
| lightGBM | blocked-insufficient-real-pairs | verified-heldout-pass | wait for eligible independent groups; preserve model |
| continuousLearning | unverified | verified-promotion-rollback-pass | inspect real promotion evidence without forcing promotion |
| historicalSatelliteIntegration | blocked-insufficient-verified-history | verified-history-fusion-pass | inspect existing history completeness |
Next priority: opticalPath and modelAgreement; do not refetch providers from acceptance. All nine formal gates remain unresolved. No new live evidence is asserted by this checkpoint.


### 2026-12-19 operational scope revision (user approved)

- Operational scoring and optical acceptance use the complete independent 300 km tier, with unchanged freshness, distance and missing-data checks. 500/800 km remain research diagnostics only; their prior failures are not reclassified as passes. No extra provider calls or schedules. Re-enable extended scoring only after complete fresh independent coverage, stable scheduled updates within existing consumption, and independent accuracy validation. Missing data is not clear sky; distance fallback uses existing cache only.
- Implementation: `d94fb40994909742041ebd088e46b192319d7bfa`, [Actions #331](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50467886665), pending live result at time of entry. Previous #330 failed final gate; feature blend 80/80, stale offshore cache, no verified satellite observation. Offline scheduled refresh regression passed in #331; no new live schedule was created.

### Resume checkpoint — run 50467886665 (12/19 16:58 Taiwan time)

Evidence commit: `d94fb40994909742041ebd088e46b192319d7bfa`. [Acceptance job and logs](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50467886665/job/155722047030).

- Final release gate: 5 of 14 checks passed. CWA ingestion (836 unique fresh stations across both feeds at run time), scheduled refresh, two snapshot/compression checks and the offline pairing regression passed. Browser acceptance and isolated deployment also passed as separate steps. These are scoped results at the time of the run.
- The nine formal blockers above remain. The 300 km path is still incomplete using fresh independent data. The offshore supplement returned stale, and the gap plan's 63 unique samples include extended research distances. Model feature arithmetic was verified at 80/80 locations. The formal score status improved to `proxy-fusion-sample-available`, with incomplete independent paths still blocking full acceptance. Preview satellite data had a 16:00 image and a 07:00 previous image (nine hours apart), so it could not qualify for motion. No verified observation pairs or model promotion evidence were available.
- Preview cache fix: retained auxiliary-model rows keep their individual acquisition times, including when a legacy row needs a snapshot-level fallback. Reject whole-grid reuse if any retained row has a stale, future or explicitly invalid timestamp. The six-hour retention limit, provider calls, quota and schedules remain as before. Local targeted regressions passed (18 tests). Next use the push-triggered existing isolated workflow to verify the change and await fresh offshore/satellite evidence from the existing collection paths.

### Resume checkpoint — run 50468779327

Evidence commit: `39919255ca81fa99cfc3eae4454ca855ef78a43d`. [Actions #332 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50468779327/job/155724795197).

- PASS: cache age regression reproduced against the prior revision, then passed locally and in Actions. All 35 local preview/Worker tests passed. The independent functional suite, preview deployment, post-deploy asset check and browser acceptance passed in Actions.
- Final release gate: 5/14 checks passed (exit 1). The same nine capability statuses from #331 are still blocked. Offshore read returned HTTP 503 `Supplement stale`; score evidence was available for 2/80 locations while feature arithmetic passed 80/80. Satellite motion rejected the 16:00 observation as stale or invalid and had 0 usable vectors. Seven eligible reviewed observations and 12 archives yielded 0 formal pairs. The audit reported 29 durable experimental candidate features; no production promotion evidence.
- Resume using the latest existing offshore/satellite collection evidence and independent archives. Also separate missing runtime evidence from missing evidence producers: the current optical and agreement code can emit a formal PASS, while CWA improvement, verified satellite-history fusion, and learning promotion/rollback report paths still need an implementation that can consume verified evidence. Keep the same final gate and do not repeat acceptance solely on unchanged inputs.


### Scheduled preview offshore grid repair (2026-12-19)

- Root cause: the hourly preview refresh reused the preceding 80 coordinates indefinitely. It could update weather values at those locations but could not improve a seasonal geometry gap.
- With both model generations already eligible, re-evaluate the six offshore points inside the existing scheduled refresh. Retain the 74 local coordinates and accept a candidate only if independent 300 km sample coverage and complete-path count do not worsen, with improvement in at least one. Use the same model requests and weighted budget. Keep the prior grid and the provider attempt/cooldown record if either model cannot supply the new grid.
- Local evidence: 36 preview/Worker tests passed. Archived geometric replay increased complete 300 km paths from 15 to 39 of 444, and covered samples from 1,344 to 1,476 of 2,664. These are modeled coverage opportunities from fixed coordinates, before provider-native coverage or freshness checks. The 500/800 km tiers remain research diagnostics. Live outcome must come from the existing scheduler and independent cache; the deployment itself does not request new model data.

### Resume checkpoint — run 50469444557

Evidence commit: `cf3026f43e13418741913d1aef41ef2b3c2901c2`. [Actions #333 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50469444557/job/155726888817).

- PASS: new rotation and failed-run retention regressions, Worker/Pages deployment, post-deployment assets, browser acceptance and independent functional tests. No forced weather update. The scheduled run recorded during acceptance preceded this deployment, so it supplies no real offshore rotation evidence.
- Final release: 5/14, same nine blockers. Offshore complement still returned 503 (stale), and model score evidence was available at 2/80 points. Seven reviewed observations all lacked a qualifying pre-event archive; none can be paired through looser distance matching. No verified satellite motion/history or production learning evidence was recorded.
- Resume with the first existing scheduled run after deployment in which both model publications qualify. Check the `Scheduled offshore grid` log and native-grid coverage. Reuse the offline checks for this revision; rerun the final release workflow when new independent evidence or a relevant code change exists.

### 300 km independent coverage feasibility and shadow guard (2026-12-19)

- The deployed preview health check still showed the pre-#333 scheduled snapshot with 80 rows. This checkpoint does not rerun upstream forecasts.
- For the immutable 74 local coordinates in the archived fixture, one request cannot supply a native cell for two path samples more than 140 km apart: the runtime permits at most 35 km from request to provider cell and 35 km from provider cell to sample. Six request coordinates cannot cover the 10 separated witnesses in the existing four-site acceptance geometry or the 16 witnesses in the archived three-day seasonal geometry. These values are mathematical lower bounds, not sufficiency estimates or live coverage. Deleting a local coordinate or changing the limits is outside this proof.
- Keep the active grid fixed while evaluating the candidate grid in a shadow geometry replay. This supersedes automatic grid rotation for a geometric improvement alone. Rotation may be enabled after a prospective same-event comparison establishes coverage and accuracy with the existing gates.
- The offshore planner now targets only the 300 km independent gaps. The live acceptance audit reports native-grid gaps, stale cache, and missing event-hour/value gaps separately. Extended geometry remains available for research. The pre-existing local model, scoring, and full release criteria are unchanged. No forecast API call, new scheduled job, or production write has been triggered by this change.

### Resume checkpoint — run 50470491282

Evidence commit: `c1ce489c9bef79d55574a156fb2d318ebaec73e1`. [Actions #334 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50470491282/job/155730228938).

- PASS: 35 local preview/Worker tests, isolated deployment, post-deployment assets, browser and independent functional integration. Final live status remains 5/14, with the same nine outstanding capabilities. The original twelve capability roll-up stays 3/12.
- The live read-only report found 23 missing core samples, all with no eligible native grid cell in range. The active 74 local coordinates and the four-site release geometry give a ten-coordinate lower bound versus six slots. The archived seasonal geometry gives a sixteen-coordinate lower bound. The dedicated supplement was stale (503). The active grid and weather model weights were preserved, with geometry changes evaluated offline.
- All seven reviewed observations still lack a qualifying pre-event forecast archive. Preserve the strict pairing and the existing satellite / independent accuracy gates. The next engineering dependency for complete core coverage is enough independently attributable, time-aligned offshore forecast cells from an existing budget or compatible read-only cache; moving six slots cannot do it.

### Satellite full-disk visual trial and non-sample blocker (2026-12-19)

- The motion collector consumes CWA East Asia IR KMZ `O-B0033-003`, then normalizes to 114–127°E, 20–29°N. On the existing three-day archived geometry (444 paths), the crop fully contains 444 core 300 km paths, 432 at 500 km, and 109 at 800 km. This measures whether the path fits in bounds, without asserting image usability. The separate prediction grid still needs independently attributable, timely ECMWF/GFS cells.
- Preview adds an on-demand visual for [CWA full-disk IR `O-B0033-001`](https://opendata.cwa.gov.tw/dataset/all/O-B0033-001). The browser requests the official JPEG only on a click. This JPEG is for visual inspection, with no interpolation, georeferenced optical-flow ingestion, weighting, or extra scheduled downloads. Do not promote the full-disk source without verifying native geometry and the observation timestamp and pair. Public direct image access was blocked in this session's browser; the integration test covers success and failure using intercepted responses.
- Reject explicitly collector-ineligible motion and motion whose declared production time is invalid or later than the evaluation clock. Historical queries still independently enforce the issue-time limit and use the recorded availability clock to evaluate each eligible frame. No image-time verification standard changed.

### Resume checkpoint — run 50471405896

Evidence commit: `b7c2d57fa11ca7a0ff76ed942f4ff8bbc42083c1`. [Actions #335 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50471405896/job/155733109893).

- PASS: deployed preview assets, desktop and mobile browser tests for click-only full-disk loading and image-error handling with intercepted responses, and satellite motion availability regressions.
- 17:30 Taiwan preview schedule was recorded as `scheduled-not-due`; the latest successful model snapshot did not change. The integrated audit again found 23 core locations without a native cell in range. The 16:00 satellite observation was stale at acceptance and yielded 0 eligible motion vectors. Final release remained 5/14 and original capability count 3/12.
- Full-disk visual inspection does not supply an automated observation pair or a model weather row. Resume wide-domain motion evaluation with an official source carrying pixel geolocation and immutable observation time, and continue independent model-native offshore coverage work separately.

### 300 km supplement persistence and satellite frame pairing repair (2026-12-19)

- The supplement validator previously saw current and older fresh patches in memory, but persisted only the just-requested coordinates. A subsequent load could lose earlier coverage. Persist the bounded union keyed by reference coordinate and model, preserve row-specific acquisition times, and retain only valid-age rows. The 80 supplemental-record limit, quota reservation, cooldown, forecast weights and schedule stay in force.
- The collector previously used its immediate predecessor even when a time-confirmed image in the local 24-hour archive was a better eligible match. Within the existing 5–30 minute pairing window, try confirmed pairs first, then the closest older frame. Verify image identities, archive filename, and availability before using them. Provisional frames remain provisional. No fetch is added.
- Offline proof: the new offshore regression first covers half a core path with retained cells, adds the other half through test replies, verifies complete coverage after reopening the stored result, then confirms the older half expires at its own acquisition time. The satellite regression verifies preference for an earlier confirmed frame, rejection of duplicate, future, unrecognized and out-of-window candidates, and exclusion of unconfirmed pairs from trusted motion.

### Resume checkpoint — run 50472008741

Evidence commit: `71f4b765439d8b722c540b586e4312c03149bb55`. [Actions #336 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50472008741/job/155734999880).

- PASS: offline supplement persistence and expiry, archived satellite-pair selection and availability, preview deployment, post-deploy assets and browser acceptance.
- Final live acceptance remained 5/14. The same 23 missing native-grid samples still lacked source data, offshore cache returned stale (503), and the 16:00 frame still supplied zero eligible vectors. Do not use the offline recovery regressions as evidence of live source recovery.

### Restore the satellite overlay control on the V5 heatmap (2026-12-19)

- The preview build retained the satellite layers on both maps, but mounted the original CWA control on the hidden V4 map. Mount that same control in the V5 map's top-right corner. Keep its default-off state, desktop and mobile controls, opacity and existing georeferenced KMZ/cached JPEG paths. Load the existing same-origin, split KMZ deployment cache. Full-disk viewing remains independent.
- Browser acceptance must enable the existing cached East Asia image, change opacity, load and unpack the actual same-origin KMZ deployment cache, and switch the overlay off at both viewports. This exercises rendering rather than just checking for the control label.
- Live gate timing: scheduled preview acquisition uses the existing half-hour slots during 11:00–18:00 and 20:30–07:30 Taiwan time and checks out this preview branch. If the 18:00 slot misses the acquisition window, the nominal next two attempts are 20:30 and 21:00; only distinct verified images with the original interval and vector rules can pass. The existing preview model Worker checks at :30; 18:30 can show state, but its current six-hour off-window refresh interval and publication gates determine whether it fetches. A normal model refresh does not by itself populate all missing offshore supplement coordinates.

### Resume checkpoint — run 50473429650

Evidence commit: `2b4fdb812cf33c35cc88e5261292119bc37ebb85`. [Actions #341 acceptance job](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50473429650/job/155739453003).

- PASS: V5 preview deployment and desktop/mobile browser checks. The restored top-right control loaded the East Asia cached image, changed opacity, decoded the real split KMZ package, and removed all overlay tiles when switched off. The separate regional overlay and full-disk viewer remain separate. Early acceptance failures were caused by tests assuming a different KMZ endpoint, a single status element, or a single image tile; live checks and the corrected regression confirmed the control.
- Formal live acceptance remains 5/14. Still 23 core native-grid gaps; last accepted display observation 16:00 Taiwan time with zero eligible motion vectors. Check the existing evening acquisition pair after the 20:30 and 21:00 nominal slots, subject to actual runs and source timestamp verification. The hourly model check alone cannot certify offshore coverage.

### Hide the standalone full-disk image on the public preview (2026-12-19)

Remove the full-disk display and its browser download button. This was a visual trial without prediction inputs. The map's regional satellite overlay, existing scheduled satellite collection, motion verification, scoring and light-path verification remain independent. Browser acceptance checks that the public map does not request the standalone full-disk image, and exercises the regional overlay on desktop and mobile.

Preview deployment and desktop/mobile browser tests passed in [Actions #342](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50474334352/job/155742242038) at `9cea9b8673f694d15f5460212becdd899fe8dcaa`. The tests confirmed the standalone image is absent and the regional map overlay still loads and clears. This is interface evidence.

### Immediate pre-event weather matching for preview observations (2026-12-19)

Saving a preview observation now persists the local record before making a bounded, read-only request with observation time, position and period. The endpoint uses the existing formal archive selector without accepting a human label, making a provider request, or writing to D1. The result and its archive provenance stay as a distinct local preview field. Missing pre-event archive and incompatible grid/hour return different outcomes, and an unavailable lookup cannot discard the saved observation. Explicit retries and browser JSON backups retain this data.
The preview lookup does not import the photo, sync the local record to central storage, mark it reviewed, or create a formal training pair. Existing authorized central audit and review remain necessary for formal pairing. Browser checks exercise both a successful response and a missing pre-event archive; the Worker suite verifies the actual compressed snapshot match, strict time provenance, and read-only behavior.

[Actions #343](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50475952574/job/155747274958) deployed commit `bf11fb8469ff0995f9697d0c0cedb95d3f72f332`. Browser acceptance passed, including the deployed endpoint probe, local-before-lookup persistence, matched response, and missing-archive response. All 36 local preview/Worker tests passed. This adds an immediate read-only pairing check to the save workflow; formal live acceptance still has unresolved data and accuracy gates.

### Compact mobile observation form (2026-12-19)

The V5 preview report form prioritizes photo selection, the observation time and period, compact coordinate entry, observation intensity and a single primary save action. The map-pick action takes the user to the visible preview map and fills the selected coordinates on return. Keep the existing EXIF processing and local-first archive matching. Fold optional photo color controls and notes separately; place data exports, retries, authorized sync and sample management in a collapsed section. This is a preview-only UI change. Mobile and desktop browser coverage checks primary button count, on-map selection and access to folded tools alongside the existing pairing checks.

[Actions #344](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50478809812/job/155756181125) deployed commit `3da81b8c3fd8763dc0d59f03a15bfad1170b3429`. Mobile and desktop browser checks verified the compact button layout, real map picking into both coordinate fields, folded management, and immediate matching after save. Existing release-data gates are tracked independently.

### Prevent high cloud-sea potential without a lower cloud layer (2026-12-19)

The ECMWF weighted potential previously renormalized the other weather factors when the cloud-top factor was unavailable. A humid valley without a bounded lower cloud layer could therefore still receive a high score. Preview now leaves cloud-sea potential undetermined unless a valid candidate layer top is below the observing elevation. If a candidate layer intersects that elevation, report possible cloud/fog at the camera rather than recommending a cloud sea. Keep the numeric index for a bounded lower layer under the existing meteorological rules; field verification and diagnostic altitude profiles remain separate. Check no-layer, above-camera, camera-in-layer and valid-lower-layer cases from the built application. This guard fixes a known false-positive condition; no measured accuracy improvement is claimed without independent same-location, same-time observations.

[Actions #346](https://github.com/tallahassee7788/Taiwan-FireCloud-AI/actions/runs/50480276617/job/155760624010) deployed commit `b503d593fe51c7751cecd4b4e3966c8c59449c46`. The packaged ECMWF scoring regression and desktop/mobile browser acceptance passed. Ordinary weather-based ranking and cloud-sea outcomes still require independent paired real-world comparison; this cloud-sea fix does not count as a live accuracy pass.

### 2026-12-23 — formal review catch-up, daily optical rollover and satellite watchdog
- Reported on 12/23: 42 durable formal pairs, no formal dates after 12/21; 35/74 complete 300 km sunrise paths; last successful satellite at 05:36 with 112 vectors. Actions #41 recorded direct metadata timeout then HTTP 403 at the relay, #42 recovered, #43 skipped after the window closed. No evidence that a reviewed photo was lost.
- Formal review: separate authenticated cache-only formal pairing from stored-only counts and external research replay. Run after review, login/sync, explicit refresh, or zero pending local batch; show reviewed dates separately from formal dates and show unresolved archive/grid causes. The existing hourly Worker checks a preview-only, daily lease for automatic catch-up, releasing on failure. No new provider requests, labels, thresholds or production database writes. The 12/22 and 12/23 mock test checks actual compressed feature persistence, offshore island coordinates, no archive exclusion and idempotency; real dates still require live audit.
- Offshore: do not charge prior rotating rows against a fresh bounded request plan; compact the fixed reference requests, choose retained rows based on native-grid and event-hour coverage, and prefer the fresh next-event plan if retaining old rows loses verified coverage. No more than 80 supplemental records or requested points; preserve the 6h guard and existing provider quota reservation/backoff. The real 74-site next event is now required by the integrated acceptance gate, in addition to original reference sites; missing remains missing. Archived synthetic rotation with partial provider hours covered 74/74 for the next event, not proof of complete current/past live coverage.
- Satellite: record relay access denial separately and suspend retries via that denied route for 24h; direct official route is still subject to the existing request budget and retry rules. Stagger the existing main workflow's 30-minute slots from other scheduled jobs, and audit closing-window freshness without fetching or pretending a paused run produced motion. No new cron, no permission bypass, no loosened timestamp/vector gate. GitHub scheduled event delay, CWA availability, and the existing 20-image/40-metadata daily caps remain external constraints.
- Local regressions: photo-review, durable feature retention, learning audit, scheduled refresh, offshore refresh/rotation, satellite retry, syntax and YAML checks passed. Live acceptance, actual formal count/dates, and sustained satellite cadence remain to be checked after deployment. Never promote research evidence as formal or delete existing samples.
