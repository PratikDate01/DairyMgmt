"""
Gauseva Local CSV Dataset Builder
Fetches the genuine open-source cattle disease symptom records from
thyagarajank/Cattle-disease-prediction-using-Machine-Learning (Training.csv + Testing.csv),
deduplicates exact source records, maps observed binary symptom indicators to Gauseva's
structured clinical CSV schema without fabricating missing numerical/metadata fields,
and writes dataset/cattle_health_dataset.csv locally.
"""

import io
import urllib.request
from pathlib import Path
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parents[2]
OUT_CSV = ROOT_DIR / "dataset" / "cattle_health_dataset.csv"

SOURCE_BASE = "https://raw.githubusercontent.com/thyagarajank/Cattle-disease-prediction-using-Machine-Learning/main/"
SOURCE_LABEL = "thyagarajank/Cattle-disease-prediction-using-Machine-Learning (Training.csv + Testing.csv)"


def main():
    df_train = pd.read_csv(io.BytesIO(urllib.request.urlopen(SOURCE_BASE + "Training.csv", timeout=20).read()))
    df_test = pd.read_csv(io.BytesIO(urllib.request.urlopen(SOURCE_BASE + "Testing.csv", timeout=20).read()))

    df_train["source_record_id"] = [f"train_{i}" for i in range(len(df_train))]
    df_test["source_record_id"] = [f"test_{i}" for i in range(len(df_test))]

    raw = pd.concat([df_train, df_test], ignore_index=True)
    feature_cols = [c for c in df_train.columns if c not in ["prognosis", "source_record_id"]]

    # Deduplicate exact source records while preserving first source_record_id
    dedup = raw.drop_duplicates(subset=feature_cols + ["prognosis"]).reset_index(drop=True)

    out = pd.DataFrame({
        "record_id": [f"GAU-{i + 1:04d}" for i in range(len(dedup))],
        "cattle_type": "Cattle",
        "age_months": "",
        "sex": "",
        "body_temperature_c": "",
        "appetite": ((dedup["loss_of_appetite"] == 1) | (dedup["anorexia"] == 1) | (dedup["reduces_feed_intake"] == 1)).map({True: "Reduced", False: "Normal"}),
        "milk_production": (dedup["reduction_milk_vields"] == 1).map({True: "Reduced", False: "Normal"}),
        "rumination": ((dedup["reduced_rumination"] == 1) | (dedup["rumenstasis"] == 1)).map({True: "Reduced", False: "Normal"}),
        "fever": ((dedup["fever"] == 1) | (dedup["high_temp"] == 1) | (dedup["intermittent_fever"] == 1)).map({True: "Present", False: "Absent"}),
        "skin_lesions": ((dedup["swelling"] == 1) | (dedup["oedema"] == 1) | (dedup["photo_sensitization"] == 1)).map({True: "Present", False: "Absent"}),
        "udder_swelling": ((dedup["udder_swelling"] == 1) | (dedup["udder_heat"] == 1) | (dedup["udder_hardeness"] == 1) | (dedup["udder_redness"] == 1) | (dedup["udder_pain"] == 1)).map({True: "Present", False: "Absent"}),
        "abnormal_milk": ((dedup["milk_flakes"] == 1) | (dedup["milk_watery"] == 1) | (dedup["milk_clots"] == 1)).map({True: "Present", False: "Absent"}),
        "lameness": ((dedup["lameness"] == 1) | (dedup["unwillingness_to_move"] == 1)).map({True: "Present", False: "Absent"}),
        "mouth_lesions": ((dedup["mucosal_lesions"] == 1) | (dedup["ulcers"] == 1) | (dedup["blisters"] == 1) | (dedup["swollen_tongue"] == 1) | (dedup["painful_tongue"] == 1)).map({True: "Present", False: "Absent"}),
        "salivation": ((dedup["salivation"] == 1) | (dedup["saliva"] == 1) | (dedup["drooling"] == 1) | (dedup["frothing_of_mouth"] == 1)).map({True: "Excessive", False: "Normal"}),
        "nasal_discharge": (dedup["nasel_discharges"] == 1).map({True: "Present", False: "Absent"}),
        "diarrhea": ((dedup["diarrhoea"] == 1) | (dedup["mild_diarrhoea"] == 1) | (dedup["highly_diarrhoea"] == 1)).map({True: "Present", False: "Absent"}),
        "respiratory_distress": ((dedup["coughing"] == 1) | (dedup["diffculty_breath"] == 1) | (dedup["rapid_breathing"] == 1) | (dedup["dyspnea"] == 1) | (dedup["shallow_breathing"] == 1) | (dedup["raised_breathing"] == 1)).map({True: "Present", False: "Absent"}),
        "abdominal_pain": ((dedup["abdominal_pain"] == 1) | (dedup["stomach_pain"] == 1) | (dedup["colic"] == 1) | (dedup["gaseous_stomach"] == 1)).map({True: "Present", False: "Absent"}),
        "lethargy_weakness": ((dedup["lethargy"] == 1) | (dedup["weakness"] == 1) | (dedup["dull"] == 1) | (dedup["depression"] == 1) | (dedup["weight_loss"] == 1) | (dedup["emaciation"] == 1)).map({True: "Present", False: "Absent"}),
        "disease_label": dedup["prognosis"].astype(str).str.strip(),
        "data_source": SOURCE_LABEL,
        "source_record_id": dedup["source_record_id"],
    })

    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(OUT_CSV, index=False)
    print(f"Saved {len(out)} genuine deduplicated records to {OUT_CSV}")


if __name__ == "__main__":
    main()
