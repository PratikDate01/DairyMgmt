# Gauseva — Phase 32: Tabular Model Selection, Reliability Improvements & Safe Prediction Integration

## 1. Files Inspected and Changed
- **Inspected:** `dataset/metadata/phase31_audit_report.md`, `dataset/cattle_health_dataset.csv`, `dataset/scripts/validate_csv_dataset.py`, `dataset/scripts/train_tabular_model.py`, `dataset/metadata/tabular_evaluation_report.json`, `ai_service/app.py`, `server/src/services/aiDiseaseService.js`, `server/src/models/DiseaseScan.js`, `server/src/controllers/diseaseScanController.js`, `client/src/pages/farmer/AIDiseaseScanner.jsx`, `client/src/pages/dashboards/AdminDashboard.jsx`.
- **Modified:**
  - `dataset/scripts/train_tabular_model.py` — 5-fold `GroupKFold` validation-only model & threshold selection (`seed=2026`), conflict map extraction, and held-out test evaluation.
  - `dataset/metadata/tabular_evaluation_report.json` & `dataset/metadata/conflicting_profiles_report.json` — Updated evaluation and conflict reports.
  - `ai_service/models/cattle_health_tabular_model.joblib` — Saved selected `LogisticRegression (balanced)` pipeline (`gauseva-tabular-logreg-v2.0`) with embedded `conflict_map` and `confidence_threshold=0.30`.
  - `ai_service/app.py` — Updated `/predict-tabular` to use the selected model, `0.30` threshold, conflict/margin ambiguity detection (`isAmbiguous`, `overlappingConditions`), and safe `503` handling.
  - `server/src/models/DiseaseScan.js`, `server/src/services/aiDiseaseService.js`, `server/src/controllers/diseaseScanController.js` — Added `isAmbiguous` and `overlappingConditions` persistence and offline fallback alignment.
  - `client/src/pages/farmer/AIDiseaseScanner.jsx`, `client/src/i18n/locales/en/farmer.json`, `client/src/i18n/locales/mr/farmer.json` — Added overlapping-symptom warning banner in English and Marathi.
  - `client/src/pages/dashboards/AdminDashboard.jsx` — Added conflicting profile count, zero-test-support class count, calibration status (`Not Established`), and unresolved licensing status.
  - `server/test/datasetAndAi.test.js` — Updated tests for `gauseva-tabular-logreg-v2.0`, `conflicting_profiles_report.json`, and `DiseaseScan` ambiguity fields.

## 2. Test-Set Contamination Assessment
- In Phase 31, `LogisticRegression` was compared against `RandomForestClassifier` on the `seed=42` test split.
- To prevent test-set contamination from driving model selection, Phase 32 created a fresh `seed=2026` outer `GroupShuffleSplit` (80% `train_val` = 365 records, 20% `test` = 83 records) and performed **all** model and threshold selection strictly via 5-fold `GroupKFold` cross-validation on `train_val` alone. Because all 448 records originate from the same fixed CSV pool, this is documented transparently in `tabular_evaluation_report.json` (`testContaminationNote`).

## 3. Model-Selection Method and Justification
5-fold `GroupKFold` cross-validation on `train_val` (365 records, grouping by full feature signature):
- `DummyClassifier (most_frequent)`: CV Acc = `0.0110`, CV Macro F1 = `0.0025`, CV Weighted F1 = `0.0042`
- `DummyClassifier (stratified)`: CV Acc = `0.0356`, CV Macro F1 = `0.0269`, CV Weighted F1 = `0.0339`
- `RandomForestClassifier (balanced)`: CV Acc = `0.6603`, CV Macro F1 = `0.5801`, CV Weighted F1 = `0.6369`
- **`LogisticRegression (balanced)`**: CV Acc = `0.7178`, CV Macro F1 = `0.6541`, CV Weighted F1 = `0.7225` (Selected)

## 4. Selected Model and Version
- **Model:** `LogisticRegression (scikit-learn, class_weight=balanced)` inside a `ColumnTransformer` (`SimpleImputer` + `OneHotEncoder`) `Pipeline`
- **Model Version:** `gauseva-tabular-logreg-v2.0` (`datasetVersion: "1.0.0"`)

## 5. Evaluation Metrics and Split Methodology
Evaluated **once** on the held-out `test` split (`83` records, `seed=2026`, `0` group overlap with `train_val`):
- **Test Accuracy:** `0.8193` (81.93%)
- **Weighted F1:** `0.8042`
- **Macro Precision:** `0.5030` | **Macro Recall:** `0.5430` | **Macro F1:** `0.5097` (averaged over all 26 classes, including 8 zero-support classes in this group-split test set)

## 6. Per-Class Results and Unsupported Classes
- **Zero-Test-Support Classes (8 classes):** `blackleg`, `bloat`, `displaced_abomasum`, `fatty_liver_syndrome`, `fog_fever`, `listeriosis`, `rift_valley_fever`, `schmallen_berg_virus` had 0 samples in the 83-record `seed=2026` group-split test set (and 9 classes in the full CSV have only 7 total records each).
- Full per-class metrics and 26×26 confusion matrix are recorded in `dataset/metadata/tabular_evaluation_report.json`.

## 7. Conflicting Symptom-Profile Analysis
- **25** distinct 15-symptom signatures (covering **127** of 448 records) map to multiple disease labels in `dataset/cattle_health_dataset.csv` (documented in `dataset/metadata/conflicting_profiles_report.json`).
- **Root Cause:** Projecting 93 binary source features onto 15 farmer-observable symptoms collapses specific clinical indicators (e.g., `acetone`/`ketosis` vs. neurological/salivation signs).
- **Mitigation:** Rather than fabricating features or deleting records, `conflict_map` is embedded in the model bundle so `/predict-tabular` flags `isAmbiguous: true` and lists `overlappingConditions` when an input matches a conflicting profile or has a top-2 probability margin `< 0.08`.

## 8. Threshold-Selection Methodology & Calibration
- **Calibration:** `calibrationEstablished: false` — with 448 records across 26 classes, reliable probability calibration is not established, and no misleading calibration layer was added.
- **Validation Threshold Sweep (`GroupKFold` OOF on 365 `train_val` records):**
  - `0.20`: coverage `0.918`, inconclusive `0.082`, accepted accuracy `0.7582`
  - `0.25`: coverage `0.866`, inconclusive `0.134`, accepted accuracy `0.7848`
  - **`0.30` (Selected):** coverage `0.773`, inconclusive `0.227`, accepted accuracy `0.8440`
  - `0.40`: coverage `0.679`, inconclusive `0.321`, accepted accuracy `0.8710`

## 9. Coverage and Inconclusive Rates
- On the 83-record held-out test set at threshold `>= 0.30`:
  - **Coverage (confident predictions):** `92.77%`
  - **Inconclusive rate:** `7.23%`
  - **Accuracy on confident predictions:** `85.71%`

## 10. Farmer-Facing Safety & API Compatibility
- Results are explicitly labeled as AI-assisted preliminary screening, never confirmed diagnoses or prescriptions.
- Overlapping symptoms trigger an explicit warning listing competing conditions (`isAmbiguous`, `overlappingConditions`) in English and Marathi.
- `/predict`, `/health`, `/model-info`, MongoDB `DiseaseScan` compatibility, cattle ownership checks, and veterinarian clinical workflows are preserved.

## 11. Test and Build Results
- **Server Test Suite (`cd server; npm test`):** `32 passed, 0 failed`
- **FastAPI Reliability Suite (`test_phase32_fastapi.py`):** Passed (valid mastitis prediction, insufficient/unknown -> inconclusive, conflicting profile -> `isAmbiguous=True` with `['Acetonaemia', 'Listeriosis']`, unavailable model -> `503`, `/predict` image endpoint compatible)
- **Client Production Build (`cd client; npm run build`):** Passed (`vite build`, 2,060 modules, 1.81s)
- **Authenticated Browser Testing:** Not executed in this session (OTP-gated UI).

## 12. Remaining Limitations & Recommended Next Steps
1. Source GitHub repository has no `LICENSE` file (`licensingStatus: unresolved`); replace with a CC BY 4.0 / explicitly licensed clinical dataset before commercial deployment.
2. Small per-class sample counts (9 classes with 7 records) and 8 zero-test-support classes under group splitting limit per-class reliability.
3. Probability calibration is not established; keep veterinary examination mandatory for all screenings.
