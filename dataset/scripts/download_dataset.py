"""
Gauseva Dataset Acquisition Script
Fetches open-access CC BY 4.0 cattle disease image datasets from Mendeley Data / Zenodo
or verifies manually downloaded archives in dataset/raw/.
"""

import json
import os
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT_DIR / "dataset" / "raw"
MANIFEST_PATH = ROOT_DIR / "dataset" / "metadata" / "dataset_manifest.json"

MENDELEY_LSD_API = "https://data.mendeley.com/public-api/datasets/w36hpf86j2/files?folder_id=root"


def ensure_dirs():
    for sub in ["raw", "processed", "train", "validation", "test", "metadata"]:
        (ROOT_DIR / "dataset" / sub).mkdir(parents=True, exist_ok=True)


def check_existing_raw():
    if not RAW_DIR.exists():
        return []
    classes = [p for p in RAW_DIR.iterdir() if p.is_dir()]
    summary = []
    for cls_dir in classes:
        imgs = [f for f in cls_dir.rglob("*") if f.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}]
        if imgs:
            summary.append((cls_dir.name, len(imgs)))
    return summary


def download_mendeley_lsd():
    print(f"Querying Mendeley Data API: {MENDELEY_LSD_API}")
    req = urllib.request.Request(MENDELEY_LSD_API, headers={"User-Agent": "Gauseva-Dataset-Fetcher/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        files = json.loads(resp.read().decode("utf-8"))

    if not isinstance(files, list) or not files:
        raise RuntimeError("No files returned from Mendeley Data API.")

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for item in files:
        filename = item.get("filename", "")
        content_details = item.get("content_details") or {}
        download_url = content_details.get("download_url")
        if not download_url:
            continue

        dest = RAW_DIR / filename
        print(f"Downloading {filename}...")
        urllib.request.urlretrieve(download_url, dest)
        if dest.suffix.lower() == ".zip":
            print(f"Extracting {filename} into {RAW_DIR}...")
            with zipfile.ZipFile(dest, "r") as zf:
                zf.extractall(RAW_DIR)
            dest.unlink(missing_ok=True)


def main():
    ensure_dirs()
    existing = check_existing_raw()
    if existing:
        print("Found existing raw dataset classes:")
        for name, count in existing:
            print(f"  - {name}: {count} images")
        return

    try:
        download_mendeley_lsd()
        summary = check_existing_raw()
        if summary:
            print("Dataset downloaded and extracted successfully:")
            for name, count in summary:
                print(f"  - {name}: {count} images")
        else:
            print("Download completed, but please organize class subfolders under dataset/raw/.")
    except Exception as exc:
        print(f"Automatic download unavailable ({exc}).")
        print("Manual acquisition instructions:")
        print("  1. Download Lumpy Skin Images Dataset (CC BY 4.0): https://data.mendeley.com/datasets/w36hpf86j2/1")
        print("  2. Optionally download FMD Cattle Dataset (CC BY 4.0): https://zenodo.org/record/7779246")
        print(f"  3. Extract class folders into: {RAW_DIR}")
        sys.exit(1)


if __name__ == "__main__":
    main()
