# Gauseva — Phase 31: CSV Dataset Quality, Model Validation & Prediction Reliability Audit

## 1. Dataset Provenance & Licensing Assessment
- **Source Repository:** `https://github.com/thyagarajank/Cattle-disease-prediction-using-Machine-Learning` (`Training.csv` + `Testing.csv`)
- **License Check:** Queried GitHub API (`license: None`). No `LICENSE` file or explicit reuse/redistribution terms exist in the repository.
- **Suitability Assessment:** Suitable for internal academic/prototype demonstration with preserved attribution (`data_source` and `source_record_id` in `dataset/cattle_health_dataset.csv`). **Not** cleared for commercial redistribution without written permission from the author or replacement with an explicitly licensed dataset (e.g., CC BY 4.0).

## 2. Dataset Quality Report (`dataset/cattle_health_dataset.csv`)
- **Total Records:** 448 (deduplicated from 2,070 raw rows; `duplicateRecordIds: 0`)
- **Disease Categories:** 26 classes (`listeriosis` 26, `infectious_bovine_rhinotracheitis` 26, `trypanosomosis` 24, `calf_pneumonia` 24, `rumen_acidosis` 24, `mastitis` 24, `blackleg` 23, `cryptosporidiosis` 23, `gut_worms` 23, `wooden_tongue` 23, `schmallen_berg_virus` 23, `acetonaemia` 23, `foot_and_mouth` 23, `calf_diphtheria` 23, `rift_valley_fever` 23, `fatty_liver_syndrome` 15, `foot_rot` 15, and 9 classes with 7 records each: `bloat`, `necrotic_enteritis`, `liver_fluke`, `coccidiosis`, `displaced_abomasum`, `ragwort_poisoning`, `traumatic_reticulitis`, `peri_weaning_diarrhoea`, `fog_fever`).
- **Distinct Symptom Profiles (15 symptom columns):** 187 unique profiles.
- **Conflicting Symptom Vectors:** 25 symptom profiles (127 records) map to more than one `disease_label` due to projecting 93 binary source features onto 15 farmer-observable symptoms.
- **Missing Values:** `age_months`, `sex`, and `body_temperature_c` are empty for all 448 records (left missing rather than fabricated); all 15 symptom columns, `cattle_type`, `disease_label`, `data_source`, and `source_record_id` have 0 missing values.
- **Independence of Observations:** Cannot be established from the source CSV (no animal ID, farm ID, or collection metadata).
- **Split Overlap:** Verified `0` symptom-group overlap between `train` (290) and `test` (114), and `0` between `validation` (44) and `test` (114).

## 3. Model Evaluation & Leakage Audit
- **Splitting & Leakage:** `GroupShuffleSplit` on the full feature signature prevents identical symptom vectors from crossing splits. `ColumnTransformer` (`SimpleImputer` + `OneHotEncoder`) is inside the `scikit-learn` `Pipeline` and fitted only on `X_train`. `X_test` (114 records) remained untouched during model selection.
- **Baseline Comparison (114-record test split):**
  - `DummyClassifier(most_frequent)`: Accuracy = `0.0000`, Macro F1 = `0.0000`, Weighted F1 = `0.0000`
  - `DummyClassifier(stratified)`: Accuracy = `0.0439`, Macro F1 = `0.0322`, Weighted F1 = `0.0491`
  - **Saved `RandomForestClassifier`**: Accuracy = `0.7807`, Macro F1 = `0.6041` (26 classes) / `0.7140` (22 present classes), Weighted F1 = `0.7650`
  - `LogisticRegression(balanced)`: Accuracy = `0.8684`, Macro F1 = `0.7874` (22 present classes), Weighted F1 = `0.8413`

## 4. Confidence Threshold & Calibration Assessment
- `RandomForestClassifier.predict_proba` averages tree-level class vote proportions across 250 trees; scores are uncalibrated preliminary screening scores, not clinically validated probabilities.
- **Validation-Split Threshold Check (44 validation samples, test untouched):**
  - Threshold `>= 0.25`: coverage `1.000` (44/44), validation accuracy `0.8409`
  - Threshold `>= 0.40`: coverage `0.886` (39/44), validation accuracy `0.8974`
- Predictions below `0.25` or with all symptoms `Unknown` return `Inconclusive — Veterinary Examination Recommended`.

## 5. Farmer Workflow, Veterinary Safety & Defect Fixes
- Verified cattle ownership check, `screeningMode: 'symptom'`, `modelVersion` / `datasetVersion` persistence, offline FastAPI inconclusive fallback, and veterinary-only diagnosis/prescription boundaries.
- Fixed broken-image rendering when `imageUrl` is empty on symptom-based scans in `client/src/pages/farmer/ScanHistory.jsx` and `client/src/pages/veterinarian/CaseDetailModal.jsx`.
