"""
Gauseva Cattle Disease PyTorch Training & Evaluation Pipeline
Trains a compact CNN classifier on dataset/train/ and dataset/validation/,
handles class imbalance with weighted CrossEntropyLoss, evaluates on the
independent dataset/test/ split, and writes evaluation_report.json.
"""

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from torch.utils.data import DataLoader, Dataset

ROOT_DIR = Path(__file__).resolve().parents[2]
DATASET_DIR = ROOT_DIR / "dataset"
METADATA_DIR = DATASET_DIR / "metadata"
MODEL_OUT = ROOT_DIR / "ai_service" / "models" / "cattle_disease_model.pth"

IMAGE_SIZE = 224
IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class CattleImageDataset(Dataset):
    def __init__(self, split_dir: Path, class_to_idx: dict, augment: bool = False):
        self.samples = []
        self.augment = augment
        for cls_name, idx in class_to_idx.items():
            cls_dir = split_dir / cls_name
            if not cls_dir.exists():
                continue
            for p in cls_dir.iterdir():
                if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".bmp"}:
                    self.samples.append((p, idx))

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, idx):
        path, label = self.samples[idx]
        with Image.open(path) as img:
            img = img.convert("RGB").resize((IMAGE_SIZE, IMAGE_SIZE), Image.BILINEAR)
            if self.augment and np.random.rand() > 0.5:
                img = img.transpose(Image.FLIP_LEFT_RIGHT)
            arr = np.asarray(img, dtype=np.float32) / 255.0
            arr = (arr - IMAGENET_MEAN) / IMAGENET_STD
            tensor = torch.from_numpy(arr.transpose(2, 0, 1))
        return tensor, label


class CattleDiseaseCNN(nn.Module):
    def __init__(self, num_classes: int):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(3, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(32, 64, kernel_size=3, padding=1),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(64, 128, kernel_size=3, padding=1),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(128, 256, kernel_size=3, padding=1),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),
            nn.AdaptiveAvgPool2d((1, 1)),
        )
        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.3),
            nn.Linear(256, num_classes),
        )

    def forward(self, x):
        return self.classifier(self.features(x))


def train_and_evaluate(epochs: int = 15, batch_size: int = 16, lr: float = 1e-3):
    train_dir = DATASET_DIR / "train"
    val_dir = DATASET_DIR / "validation"
    test_dir = DATASET_DIR / "test"

    classes = sorted([d.name for d in train_dir.iterdir() if d.is_dir()])
    if len(classes) < 2:
        raise RuntimeError(f"Need at least 2 classes in {train_dir} to train.")

    class_to_idx = {c: i for i, c in enumerate(classes)}
    train_ds = CattleImageDataset(train_dir, class_to_idx, augment=True)
    val_ds = CattleImageDataset(val_dir, class_to_idx, augment=False)
    test_ds = CattleImageDataset(test_dir, class_to_idx, augment=False)

    if len(train_ds) == 0 or len(test_ds) == 0:
        raise RuntimeError("Train or test dataset split is empty. Run prepare_dataset.py first.")

    # Compute inverse-frequency class weights for imbalance
    counts = np.bincount([lbl for _, lbl in train_ds.samples], minlength=len(classes))
    weights = counts.sum() / (len(classes) * np.maximum(counts, 1))
    class_weights = torch.tensor(weights, dtype=torch.float32)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = CattleDiseaseCNN(num_classes=len(classes)).to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights.to(device))
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)

    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True)
    val_loader = DataLoader(val_ds, batch_size=batch_size, shuffle=False)
    test_loader = DataLoader(test_ds, batch_size=batch_size, shuffle=False)

    best_val_acc = 0.0
    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        for x, y in train_loader:
            x, y = x.to(device), y.to(device)
            optimizer.zero_grad()
            logits = model(x)
            loss = criterion(logits, y)
            loss.backward()
            optimizer.step()
            running_loss += loss.item() * x.size(0)

        model.eval()
        val_preds, val_targets = [], []
        with torch.no_grad():
            for x, y in val_loader:
                preds = model(x.to(device)).argmax(dim=1).cpu().tolist()
                val_preds.extend(preds)
                val_targets.extend(y.tolist())
        val_acc = accuracy_score(val_targets, val_preds) if val_targets else 0.0
        print(f"Epoch {epoch}/{epochs} | Train Loss: {running_loss / len(train_ds):.4f} | Val Acc: {val_acc:.4f}")

        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            torch.save(
                {
                    "model_state_dict": model.state_dict(),
                    "classes": classes,
                    "image_size": IMAGE_SIZE,
                    "model_version": "gauseva-cattle-v1.0",
                },
                MODEL_OUT,
            )

    # Independent test set evaluation
    checkpoint = torch.load(MODEL_OUT, map_location=device, weights_only=True)
    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()

    test_preds, test_targets = [], []
    with torch.no_grad():
        for x, y in test_loader:
            preds = model(x.to(device)).argmax(dim=1).cpu().tolist()
            test_preds.extend(preds)
            test_targets.extend(y.tolist())

    report_dict = classification_report(test_targets, test_preds, target_names=classes, output_dict=True, zero_division=0)
    cm = confusion_matrix(test_targets, test_preds).tolist()
    test_acc = accuracy_score(test_targets, test_preds)

    eval_report = {
        "modelVersion": "gauseva-cattle-v1.0",
        "evaluatedAt": datetime.now(timezone.utc).isoformat(),
        "testSampleCount": len(test_ds),
        "classes": classes,
        "accuracy": round(float(test_acc), 4),
        "macroPrecision": round(float(report_dict["macro avg"]["precision"]), 4),
        "macroRecall": round(float(report_dict["macro avg"]["recall"]), 4),
        "macroF1": round(float(report_dict["macro avg"]["f1-score"]), 4),
        "perClass": {c: report_dict[c] for c in classes},
        "confusionMatrix": cm,
    }

    (METADATA_DIR / "evaluation_report.json").write_text(json.dumps(eval_report, indent=2), encoding="utf-8")
    print("Test Evaluation Complete:")
    print(json.dumps(eval_report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-3)
    args = parser.parse_args()
    train_and_evaluate(epochs=args.epochs, batch_size=args.batch_size, lr=args.lr)
