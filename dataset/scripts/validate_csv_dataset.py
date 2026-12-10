"""
Gauseva CSV Dataset Validator
Verifies dataset/cattle_health_dataset.csv schema, unique record IDs,
duplicate symptom profiles, categorical values, numerical ranges, missing values,
disease-label consistency, and source metadata.
Writes dataset/metadata/csv_dataset_report.json.
"""

import json
from datetime import datetime, timezone
from pathlib import Path
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parents[2]
CSV_PATH = ROOT_DIR / "dataset" / "cattle_health_dataset.csv"
REPORT_PATH = ROOT_DIR / "dataset" / "metadata" / "csv_dataset_report.json"

REQUIRED_COLUMNS = [
    "record_id",
    "cattle_type",
    "age_months",
    "sex",
    "body_temperature_c",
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
    "disease_label",
    "data_source",
    "source_record_id",
]

ALLOWED_CATEGORICALS = {
    "cattle_type": {"Cow", "Buffalo", "Cattle"},
    "sex": {"Male", "Female"},
    "appetite": {"Normal", "Reduced", "Absent"},
    "milk_production": {"Normal", "Reduced", "Not Applicable"},
    "rumination": {"Normal", "Reduced"},
    "fever": {"Present", "Absent"},
    "skin_lesions": {"Present", "Absent"},
    "udder_swelling": {"Present", "Absent"},
    "abnormal_milk": {"Present", "Absent"},
    "lameness": {"Present", "Absent"},
    "mouth_lesions": {"Present", "Absent"},
    "salivation": {"Normal", "Excessive"},
    "nasal_discharge": {"Present", "Absent"},
    "diarrhea": {"Present", "Absent"},
    "respiratory_distress": {"Present", "Absent"},
    "abdominal_pain": {"Present", "Absent"},
    "lethargy_weakness": {"Present", "Absent"},
}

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


def validate_csv(csv_path: Path = CSV_PATH, report_path: Path = REPORT_PATH) -> dict:
    if not csv_path.exists():
        raise FileNotFoundError(f"CSV dataset not found: {csv_path}")

    df = pd.read_csv(csv_path, keep_default_na=True)
    missing_cols = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing required columns: {missing_cols}")

    total_records = int(len(df))
    unique_id_count = int(df["record_id"].nunique(dropna=True))
    duplicate_record_ids = int(total_records - unique_id_count)

    # Check exact duplicates across symptom + label columns
    dup_feature_label = int(df.duplicated(subset=SYMPTOM_COLS + ["disease_label"]).sum())

    # Validate categorical values
    invalid_categorical_rows = {}
    for col, allowed in ALLOWED_CATEGORICALS.items():
        non_null = df[col].dropna().astype(str).str.strip()
        bad = non_null[~non_null.isin(allowed)]
        if len(bad) > 0:
            invalid_categorical_rows[col] = int(len(bad))

    # Validate numerical ranges where present
    invalid_numeric_rows = {}
    if df["age_months"].notna().any():
        ages = pd.to_numeric(df["age_months"], errors="coerce")
        bad_ages = ages[(ages.notna()) & ((ages < 0) | (ages > 360))]
        if len(bad_ages) > 0:
            invalid_numeric_rows["age_months"] = int(len(bad_ages))
    if df["body_temperature_c"].notna().any():
        temps = pd.to_numeric(df["body_temperature_c"], errors="coerce")
        bad_temps = temps[(temps.notna()) & ((temps < 34.0) | (temps > 44.0))]
        if len(bad_temps) > 0:
            invalid_numeric_rows["body_temperature_c"] = int(len(bad_temps))

    # Missing value counts
    missing_values = {col: int(df[col].isna().sum()) for col in REQUIRED_COLUMNS}

    # Label & source consistency
    missing_labels = int(df["disease_label"].isna().sum() + (df["disease_label"].astype(str).str.strip() == "").sum())
    missing_sources = int(df["data_source"].isna().sum() + (df["data_source"].astype(str).str.strip() == "").sum())

    class_distribution = {str(k): int(v) for k, v in df["disease_label"].value_counts().items()}
    source_distribution = {str(k): int(v) for k, v in df["data_source"].value_counts().items()}

    is_valid = (
        len(missing_cols) == 0
        and duplicate_record_ids == 0
        and len(invalid_categorical_rows) == 0
        and len(invalid_numeric_rows) == 0
        and missing_labels == 0
        and missing_sources == 0
        and total_records > 0
    )

    report = {
        "csvFile": csv_path.name,
        "datasetVersion": "1.0.0",
        "validatedAt": datetime.now(timezone.utc).isoformat(),
        "validationStatus": "VALID" if is_valid else "INVALID",
        "totalRecords": total_records,
        "validRecords": total_records if is_valid else 0,
        "uniqueRecordIds": unique_id_count,
        "duplicateRecordIds": duplicate_record_ids,
        "duplicateSymptomLabelProfiles": dup_feature_label,
        "distinctSymptomProfiles": int(df.drop_duplicates(subset=SYMPTOM_COLS).shape[0]),
        "missingValueCounts": missing_values,
        "invalidCategoricalCounts": invalid_categorical_rows,
        "invalidNumericCounts": invalid_numeric_rows,
        "numberOfDiseaseCategories": len(class_distribution),
        "classDistribution": class_distribution,
        "sourceDistribution": source_distribution,
        "excludedRecords": [],
        "notes": "age_months, sex, and body_temperature_c are left empty where not provided by the original source dataset rather than fabricated.",
    }

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    res = validate_csv()
    print(json.dumps(res, indent=2))
