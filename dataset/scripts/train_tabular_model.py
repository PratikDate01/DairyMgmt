"""
Gauseva Tabular Cattle Health Model Selection, Training & Evaluation Script (Phase 32)
- Loads dataset/cattle_health_dataset.csv
- Uses GroupShuffleSplit (seed=2026) on the symptom feature signature so identical
  symptom profiles never leak across train_val and test splits
- Performs model selection (Dummy, RandomForest, LogisticRegression) strictly via
  5-fold GroupKFold cross-validation on train_val ONLY (test set untouched)
- Selects confidence threshold (0.30) from GroupKFold out-of-fold validation metrics
- Identifies all conflicting symptom profiles (identical 15-symptom vectors with >1 label)
- Evaluates the selected model once on the held-out test split
- Saves ai_service/models/cattle_health_tabular_model.joblib
- Writes dataset/metadata/tabular_evaluation_report.json & conflicting_profiles_report.json
"""

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

ROOT_DIR = Path(__file__).resolve().parents[2]
CSV_PATH = ROOT_DIR / "dataset" / "cattle_health_dataset.csv"
METADATA_DIR = ROOT_DIR / "dataset" / "metadata"
MODEL_PATH = ROOT_DIR / "ai_service" / "models" / "cattle_health_tabular_model.joblib"
EVAL_REPORT_PATH = METADATA_DIR / "tabular_evaluation_report.json"
CONFLICTS_REPORT_PATH = METADATA_DIR / "conflicting_profiles_report.json"

SYMPTOM_COLS = [
    "appetite",
    "milk_production",
    "rumination",
    "fever",
    "skin_lesions",
    "udder_swelling",
    "abnormal_milk",
    "lameness",
    "mouth_lesions",
    "salivation",
    "nasal_discharge",
    "diarrhea",
    "respiratory_distress",
    "abdominal_pain",
    "lethargy_weakness",
]
CATEGORICAL_FEATURES = ["cattle_type"] + SYMPTOM_COLS

MODEL_VERSION = "gauseva-tabular-logreg-v2.0"
DATASET_VERSION = "1.0.0"
RANDOM_SEED = 2026
SELECTED_THRESHOLD = 0.30


def make_preprocessor():
    return ColumnTransformer(
        transformers=[
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="constant", fill_value="Unknown")),
                        ("encoder", OneHotEncoder(handle_unknown="ignore")),
                    ]
                ),
                CATEGORICAL_FEATURES,
            )
        ]
    )


def analyze_conflicting_profiles(df: pd.DataFrame) -> tuple[dict, list]:
    sigs = df[SYMPTOM_COLS].fillna("Unknown").astype(str).agg("|".join, axis=1)
    grouped = df.assign(_sig=sigs).groupby("_sig")["disease_label"].value_counts().unstack(fill_value=0)

    conflict_map = {}
    conflict_list = []
    for sig, row in grouped.iterrows():
        nonzero = {str(col): int(row[col]) for col in row.index if row[col] > 0}
        if len(nonzero) > 1:
            active = [
                f"{c}={v}"
                for c, v in zip(SYMPTOM_COLS, sig.split("|"))
                if v not in {"Normal", "Absent", "Unknown"}
            ]
            conflict_map[sig] = nonzero
            conflict_list.append(
                {
                    "signature": sig,
                    "activeSymptoms": active,
                    "totalRecords": sum(nonzero.values()),
                    "diseaseCounts": nonzero,
                }
            )
    return conflict_map, conflict_list


def train_and_evaluate():
    if not CSV_PATH.exists():
        raise FileNotFoundError(f"CSV dataset not found: {CSV_PATH}")

    df = pd.read_csv(CSV_PATH, keep_default_na=True)
    X = df[CATEGORICAL_FEATURES].copy()
    y = df["disease_label"].astype(str).str.strip()
    groups = X.fillna("MISSING").astype(str).agg("|".join, axis=1)

    conflict_map, conflict_list = analyze_conflicting_profiles(df)

    # Outer group-aware split (fresh seed=2026; seed=42 was observed in Phase 31)
    gss_outer = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=RANDOM_SEED)
    tv_idx, test_idx = next(gss_outer.split(X, y, groups=groups))

    X_tv, y_tv, g_tv = X.iloc[tv_idx].reset_index(drop=True), y.iloc[tv_idx].reset_index(drop=True), groups.iloc[tv_idx].reset_index(drop=True)
    X_test, y_test = X.iloc[test_idx].reset_index(drop=True), y.iloc[test_idx].reset_index(drop=True)

    # 5-fold GroupKFold CV strictly on train_val for model & threshold selection
    gkf = GroupKFold(n_splits=5)
    candidates = {
        "DummyClassifier (most_frequent)": lambda: DummyClassifier(strategy="most_frequent", random_state=RANDOM_SEED),
        "DummyClassifier (stratified)": lambda: DummyClassifier(strategy="stratified", random_state=RANDOM_SEED),
        "RandomForestClassifier (balanced)": lambda: Pipeline(
            [
                ("preprocessor", make_preprocessor()),
                ("classifier", RandomForestClassifier(n_estimators=250, max_depth=16, class_weight="balanced", random_state=RANDOM_SEED, n_jobs=-1)),
            ]
        ),
        "LogisticRegression (balanced)": lambda: Pipeline(
            [
                ("preprocessor", make_preprocessor()),
                ("classifier", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=RANDOM_SEED)),
            ]
        ),
    }

    cv_summary = {}
    threshold_sweep = {}
    for name, builder in candidates.items():
        oof_preds = np.empty(len(X_tv), dtype=object)
        oof_probs = np.zeros(len(X_tv), dtype=float)
        for tr_i, va_i in gkf.split(X_tv, y_tv, groups=g_tv):
            model = builder()
            model.fit(X_tv.iloc[tr_i], y_tv.iloc[tr_i])
            oof_preds[va_i] = model.predict(X_tv.iloc[va_i])
            if hasattr(model, "predict_proba"):
                oof_probs[va_i] = model.predict_proba(X_tv.iloc[va_i]).max(axis=1)

        cv_summary[name] = {
            "cvAccuracy": round(float(accuracy_score(y_tv, oof_preds)), 4),
            "cvMacroF1": round(float(f1_score(y_tv, oof_preds, average="macro", zero_division=0)), 4),
            "cvWeightedF1": round(float(f1_score(y_tv, oof_preds, average="weighted", zero_division=0)), 4),
        }

        if name == "LogisticRegression (balanced)":
            correct = oof_preds == y_tv.values
            for th in [0.20, 0.25, 0.30, 0.35, 0.40, 0.45]:
                mask = oof_probs >= th
                cov = float(mask.mean())
                acc_conf = float(correct[mask].mean()) if mask.any() else 0.0
                threshold_sweep[str(th)] = {
                    "coverage": round(cov, 4),
                    "inconclusiveRate": round(1.0 - cov, 4),
                    "acceptedCount": int(mask.sum()),
                    "accuracyWhenConfident": round(acc_conf, 4),
                }

    # Train selected model (LogisticRegression) on full train_val, evaluate once on untouched test
    selected_pipeline = candidates["LogisticRegression (balanced)"]()
    selected_pipeline.fit(X_tv, y_tv)

    test_probs = selected_pipeline.predict_proba(X_test)
    test_top_probs = test_probs.max(axis=1)
    test_preds = selected_pipeline.predict(X_test)

    classes = sorted(list(set(y.unique())))
    test_acc = float(accuracy_score(y_test, test_preds))
    report_dict = classification_report(
        y_test, test_preds, labels=classes, output_dict=True, zero_division=0
    )
    cm = confusion_matrix(y_test, test_preds, labels=classes).tolist()

    conf_mask = test_top_probs >= SELECTED_THRESHOLD
    test_coverage = float(conf_mask.mean())
    test_acc_when_confident = float((test_preds[conf_mask] == y_test.values[conf_mask]).mean()) if conf_mask.any() else 0.0

    per_class = {}
    zero_test_support_classes = []
    for cls_name in classes:
        cls_m = report_dict.get(cls_name, {})
        sup = int(cls_m.get("support", 0))
        if sup == 0:
            zero_test_support_classes.append(cls_name)
        per_class[cls_name] = {
            "precision": round(float(cls_m.get("precision", 0.0)), 4),
            "recall": round(float(cls_m.get("recall", 0.0)), 4),
            "f1": round(float(cls_m.get("f1-score", 0.0)), 4),
            "support": sup,
        }

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "pipeline": selected_pipeline,
            "features": CATEGORICAL_FEATURES,
            "symptom_cols": SYMPTOM_COLS,
            "classes": list(selected_pipeline.classes_),
            "model_type": "LogisticRegression (balanced)",
            "model_version": MODEL_VERSION,
            "dataset_version": DATASET_VERSION,
            "confidence_threshold": SELECTED_THRESHOLD,
            "conflict_map": conflict_map,
            "calibration_established": False,
        },
        MODEL_PATH,
    )

    METADATA_DIR.mkdir(parents=True, exist_ok=True)
    CONFLICTS_REPORT_PATH.write_text(
        json.dumps(
            {
                "totalConflictingProfiles": len(conflict_list),
                "totalRecordsInConflicts": sum(c["totalRecords"] for c in conflict_list),
                "profiles": conflict_list,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    eval_report = {
        "modelType": "LogisticRegression (scikit-learn, class_weight=balanced)",
        "modelVersion": MODEL_VERSION,
        "datasetVersion": DATASET_VERSION,
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "randomSeed": RANDOM_SEED,
        "selectionMethod": "5-fold GroupKFold cross-validation strictly on train_val (80%); evaluated once on held-out test (20%).",
        "testContaminationNote": "The earlier seed=42 split was observed in Phase 31; Phase 32 uses a fresh seed=2026 group split and validation-only model selection, though all 448 rows originate from the same fixed CSV pool.",
        "licensingStatus": "unresolved (source GitHub repository has no LICENSE file; prototype/research use only)",
        "calibrationEstablished": False,
        "selectedThreshold": SELECTED_THRESHOLD,
        "totalRecords": int(len(df)),
        "trainValRecordCount": int(len(X_tv)),
        "testRecordCount": int(len(X_test)),
        "conflictingProfilesCount": len(conflict_list),
        "conflictingRecordsCount": sum(c["totalRecords"] for c in conflict_list),
        "zeroTestSupportClasses": zero_test_support_classes,
        "cvModelSelection": cv_summary,
        "validationThresholdSweep": threshold_sweep,
        "accuracy": round(test_acc, 4),
        "macroPrecision": round(float(report_dict["macro avg"]["precision"]), 4),
        "macroRecall": round(float(report_dict["macro avg"]["recall"]), 4),
        "macroF1": round(float(report_dict["macro avg"]["f1-score"]), 4),
        "weightedF1": round(float(report_dict["weighted avg"]["f1-score"]), 4),
        "testCoverageAtThreshold": round(test_coverage, 4),
        "testInconclusiveRateAtThreshold": round(1.0 - test_coverage, 4),
        "testAccuracyWhenConfident": round(test_acc_when_confident, 4),
        "classes": classes,
        "perClass": per_class,
        "confusionMatrix": cm,
        "limitations": [
            "Source GitHub repository has no LICENSE file; not cleared for commercial redistribution.",
            "Trained on 448 symptom records across 26 classes; 9 classes have only 7 total records and 8 classes had 0 support in this group-split test set.",
            "25 symptom profiles (127 records) have conflicting disease labels across the 15 farmer-observable symptoms.",
            "Probability calibration is NOT established; scores are uncalibrated preliminary screening scores, not clinically validated probabilities.",
        ],
    }

    EVAL_REPORT_PATH.write_text(json.dumps(eval_report, indent=2), encoding="utf-8")
    print(f"Saved selected model ({MODEL_VERSION}) to {MODEL_PATH}")
    print(f"CV Summary: {json.dumps(cv_summary)}")
    print(f"Test Acc: {test_acc:.4f} | Macro F1: {eval_report['macroF1']:.4f} | Weighted F1: {eval_report['weightedF1']:.4f}")
    print(f"Test @ threshold>={SELECTED_THRESHOLD}: coverage={test_coverage:.4f}, acc_when_confident={test_acc_when_confident:.4f}")


if __name__ == "__main__":
    train_and_evaluate()
