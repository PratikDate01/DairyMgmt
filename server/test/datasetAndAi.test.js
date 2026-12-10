import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { analyzeCattleImage, analyzeCattleSymptoms } from '../src/services/aiDiseaseService.js';
import DiseaseScan from '../src/models/DiseaseScan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_DIR = path.resolve(__dirname, '../../dataset');

describe('Cattle Health Dataset & AI Screening Suite', () => {
  it('1. Dataset manifest exists with genuine provenance, DOI, and CC BY 4.0 license', async () => {
    const raw = await fs.readFile(path.join(DATASET_DIR, 'metadata/dataset_manifest.json'), 'utf-8');
    const manifest = JSON.parse(raw);

    assert.ok(manifest.datasetName);
    assert.ok(Array.isArray(manifest.sources) && manifest.sources.length >= 2);
    assert.equal(manifest.sources[0].license, 'CC BY 4.0');
    assert.ok(manifest.sources[0].doi);
    assert.ok(Array.isArray(manifest.supportedCategories) && manifest.supportedCategories.length >= 2);
  });

  it('2. Label mapping defines veterinary recommendation and visual indicators', async () => {
    const raw = await fs.readFile(path.join(DATASET_DIR, 'metadata/label_mapping.json'), 'utf-8');
    const mapping = JSON.parse(raw);

    assert.ok(mapping.lumpy_skin);
    assert.equal(mapping.lumpy_skin.veterinarianRecommended, true);
    assert.ok(mapping.normal_skin);
    assert.equal(mapping.normal_skin.veterinarianRecommended, false);
  });

  it('3. analyzeCattleImage preserves API contract and medical disclaimer', async () => {
    const result = await analyzeCattleImage({
      imageUrl: '/api/uploads/image/64f123456789abcdef012345',
      animalType: 'bull',
      animalIdTag: 'BULL-101',
      symptoms: 'Skin nodules'
    });

    assert.ok(result.detectedCondition);
    assert.equal(typeof result.confidence, 'number');
    assert.ok(result.recommendations);
    assert.ok(result.disclaimer.toLowerCase().includes('veterinarian'));
    assert.ok(!result.detectedCondition.toLowerCase().includes('mastitis'));
    assert.equal(result.inferenceSource, 'preliminary_screening_fallback');
  });

  it('4. Local CSV dataset exists with >= 100 genuine records and VALID report', async () => {
    const csvText = await fs.readFile(path.join(DATASET_DIR, 'cattle_health_dataset.csv'), 'utf-8');
    const lines = csvText.trim().split(/\r?\n/);
    assert.ok(lines.length - 1 >= 100, `Expected >= 100 records, got ${lines.length - 1}`);

    const csvReportRaw = await fs.readFile(path.join(DATASET_DIR, 'metadata/csv_dataset_report.json'), 'utf-8');
    const csvReport = JSON.parse(csvReportRaw);
    assert.equal(csvReport.validationStatus, 'VALID');
    assert.equal(csvReport.validRecords, 448);
    assert.equal(csvReport.duplicateRecordIds, 0);
  });

  it('5. Tabular evaluation report, conflict report, and trained LogisticRegression model exist', async () => {
    const evalRaw = await fs.readFile(path.join(DATASET_DIR, 'metadata/tabular_evaluation_report.json'), 'utf-8');
    const evalReport = JSON.parse(evalRaw);
    assert.equal(evalReport.modelVersion, 'gauseva-tabular-logreg-v2.0');
    assert.ok(evalReport.trainValRecordCount > 0 && evalReport.testRecordCount > 0);
    assert.equal(evalReport.calibrationEstablished, false);
    assert.equal(typeof evalReport.accuracy, 'number');
    assert.equal(typeof evalReport.weightedF1, 'number');

    const conflictsRaw = await fs.readFile(path.join(DATASET_DIR, 'metadata/conflicting_profiles_report.json'), 'utf-8');
    const conflicts = JSON.parse(conflictsRaw);
    assert.equal(conflicts.totalConflictingProfiles, 25);
    assert.equal(conflicts.totalRecordsInConflicts, 127);

    const modelPath = path.resolve(__dirname, '../../ai_service/models/cattle_health_tabular_model.joblib');
    const stat = await fs.stat(modelPath);
    assert.ok(stat.size > 0);
  });

  it('6. DiseaseScan supports symptom screeningMode, ambiguity fields, and offline fallback', async () => {
    const scan = new DiseaseScan({
      farmer: new mongoose.Types.ObjectId(),
      cattle: new mongoose.Types.ObjectId(),
      screeningMode: 'symptom',
      symptomDetails: { udder_swelling: 'Present', abnormal_milk: 'Present' },
      detectedCondition: 'Possible Mastitis (Preliminary Symptom Screening)',
      symptoms: 'Udder swelling, abnormal milk',
      inferenceSource: 'tabular_csv_model',
      isAmbiguous: true,
      overlappingConditions: ['Acetonaemia', 'Listeriosis']
    });
    await scan.validate();
    assert.equal(scan.screeningMode, 'symptom');
    assert.equal(scan.isAmbiguous, true);
    assert.equal(scan.overlappingConditions.length, 2);

    const offlineRes = await analyzeCattleSymptoms({ udder_swelling: 'Present' });
    assert.ok(offlineRes.detectedCondition);
    assert.equal(offlineRes.isInconclusive, true);
    assert.equal(offlineRes.veterinarianRecommended, true);
  });
});
