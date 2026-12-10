"""
Gauseva Dataset Preparation & Leakage-Free Split Script
- Normalizes class folder names using canonical mapping
- Deduplicates images by SHA-256 content hash so identical images never span train/val/test
- Verifies image integrity using Pillow
- Performs stratified 70% / 15% / 15% train / validation / test split
- Writes split_report.json to dataset/metadata/
"""

import hashlib
import json
import random
import shutil
from collections import defaultdict
from pathlib import Path
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parents[2]
DATASET_DIR = ROOT_DIR / "dataset"
RAW_DIR = DATASET_DIR / "raw"
PROCESSED_DIR = DATASET_DIR / "processed"
METADATA_DIR = DATASET_DIR / "metadata"

SUPPORTED_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}

CANONICAL_CLASS_MAP = {
    "lumpy skin": "lumpy_skin",
    "lumpy_skin": "lumpy_skin",
    "lumpy": "lumpy_skin",
    "lsd": "lumpy_skin",
    "normal skin": "normal_skin",
    "normal_skin": "normal_skin",
    "normal": "normal_skin",
    "healthy": "normal_skin",
    "fmd": "fmd",
    "foot and mouth disease": "fmd",
    "foot_and_mouth": "fmd",
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def is_valid_image(path: Path) -> bool:
    try:
        with Image.open(path) as img:
            img.verify()
        return True
    except Exception:
        return False


def main(seed: int = 42):
    random.seed(seed)
    if not RAW_DIR.exists():
        raise FileNotFoundError(f"Raw dataset directory not found: {RAW_DIR}")

    seen_hashes = set()
    duplicate_count = 0
    corrupted_count = 0
    class_files = defaultdict(list)

    for folder in RAW_DIR.rglob("*"):
        if not folder.is_dir():
            continue
        canonical = CANONICAL_CLASS_MAP.get(folder.name.strip().lower())
        if not canonical:
            continue

        for file_path in folder.iterdir():
            if not file_path.is_file() or file_path.suffix.lower() not in SUPPORTED_EXTS:
                continue
            if not is_valid_image(file_path):
                corrupted_count += 1
                continue
            digest = sha256_file(file_path)
            if digest in seen_hashes:
                duplicate_count += 1
                continue
            seen_hashes.add(digest)
            class_files[canonical].append((file_path, digest))

    if not class_files:
        raise RuntimeError(
            f"No valid labeled images found under {RAW_DIR}. "
            "Expected subfolders such as 'LUMPY SKIN', 'NORMAL SKIN', or 'FMD'."
        )

    for split in ["train", "validation", "test"]:
        split_dir = DATASET_DIR / split
        if split_dir.exists():
            shutil.rmtree(split_dir)
        split_dir.mkdir(parents=True, exist_ok=True)

    split_counts = {s: {} for s in ["train", "validation", "test"]}

    for cls_name, items in sorted(class_files.items()):
        random.shuffle(items)
        n = len(items)
        n_train = int(0.70 * n)
        n_val = int(0.15 * n)

        splits = {
            "train": items[:n_train],
            "validation": items[n_train : n_train + n_val],
            "test": items[n_train + n_val :],
        }

        for split_name, subset in splits.items():
            out_dir = DATASET_DIR / split_name / cls_name
            out_dir.mkdir(parents=True, exist_ok=True)
            for idx, (src_path, digest) in enumerate(subset):
                dest = out_dir / f"{cls_name}_{idx:05d}_{digest[:8]}{src_path.suffix.lower()}"
                shutil.copy2(src_path, dest)
            split_counts[split_name][cls_name] = len(subset)

    report = {
        "seed": seed,
        "totalUniqueValidImages": sum(len(v) for v in class_files.values()),
        "duplicatesRemoved": duplicate_count,
        "corruptedRemoved": corrupted_count,
        "classes": {k: len(v) for k, v in sorted(class_files.items())},
        "splits": split_counts,
    }

    METADATA_DIR.mkdir(parents=True, exist_ok=True)
    report_path = METADATA_DIR / "split_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
