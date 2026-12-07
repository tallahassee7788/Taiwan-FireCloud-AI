# Data and model governance

1. Archive raw source payloads with fetch timestamps and dataset IDs.
2. Record the exact observation/forecast snapshot used for each prediction.
3. Keep sunrise and sunset labels separate.
4. A user photo or rating is not automatically a verified binary label.
5. Use reviewer status and label-quality fields; only verified labels enter training.
6. Split train/validation by time, never randomly across adjacent time samples.
7. Report ROC-AUC, log loss, Brier score, calibration and sample counts.
8. Promote a candidate only after independent review and agreed thresholds.
9. Keep model versions and the previous active artifact for rollback.
10. Missing cloud-base/cloud-top fields remain missing; do not invent values.
