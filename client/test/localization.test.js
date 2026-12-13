import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import i18n, { LANGUAGE_STORAGE_KEY, changeAppLanguage } from '../src/i18n/index.js';
import {
  getStatusLabel,
  getRoleLabel,
  getSessionLabel,
  getGenderLabel,
  getFodderCategoryLabel,
  getMedicineCategoryLabel,
  getUnitLabel,
  getSymptomOptionLabel
} from '../src/i18n/statusMap.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.resolve(__dirname, '../src/i18n/locales');
const SRC_DIR = path.resolve(__dirname, '../src');

const NAMESPACES = [
  'admin',
  'auth',
  'common',
  'complaints',
  'dairyOwner',
  'farmer',
  'medicalProvider',
  'validation',
  'veterinarian'
];

const flattenKeys = (obj, prefix = '') => {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v, full));
    } else {
      out[full] = v;
    }
  }
  return out;
};

const collectJsxFiles = async (dir) => {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsxFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith('.jsx')) {
      files.push(full);
    }
  }
  return files;
};

describe('Website-Wide English & Marathi Localization Suite', () => {
  it('1. 100% EN/MR translation key parity across all 9 namespaces with zero empty Marathi values', async () => {
    let enTotal = 0;
    let mrTotal = 0;

    for (const ns of NAMESPACES) {
      const enJson = JSON.parse(await fs.readFile(path.join(LOCALES_DIR, 'en', `${ns}.json`), 'utf-8'));
      const mrJson = JSON.parse(await fs.readFile(path.join(LOCALES_DIR, 'mr', `${ns}.json`), 'utf-8'));
      const enFlat = flattenKeys(enJson);
      const mrFlat = flattenKeys(mrJson);

      enTotal += Object.keys(enFlat).length;
      mrTotal += Object.keys(mrFlat).length;

      for (const key of Object.keys(enFlat)) {
        assert.ok(key in mrFlat, `Missing Marathi key: ${ns}:${key}`);
        assert.ok(String(mrFlat[key]).trim().length > 0, `Empty Marathi value: ${ns}:${key}`);
      }
      for (const key of Object.keys(mrFlat)) {
        assert.ok(key in enFlat, `Missing English key: ${ns}:${key}`);
      }
    }

    assert.equal(enTotal, mrTotal);
    assert.ok(enTotal >= 1800, `Expected >= 1800 keys, found ${enTotal}`);
  });

  it('2. Every namespaced t() call in JSX files resolves in both EN and MR resources', async () => {
    const enResources = {};
    const mrResources = {};
    for (const ns of NAMESPACES) {
      enResources[ns] = flattenKeys(JSON.parse(await fs.readFile(path.join(LOCALES_DIR, 'en', `${ns}.json`), 'utf-8')));
      mrResources[ns] = flattenKeys(JSON.parse(await fs.readFile(path.join(LOCALES_DIR, 'mr', `${ns}.json`), 'utf-8')));
    }

    const jsxFiles = await collectJsxFiles(SRC_DIR);
    assert.ok(jsxFiles.length >= 45);

    const tRegex = /\bt\(\s*['"]([a-zA-Z0-9_.:-]+)['"]/g;
    const missing = [];
    for (const file of jsxFiles) {
      const text = await fs.readFile(file, 'utf-8');
      let m;
      while ((m = tRegex.exec(text)) !== null) {
        const expr = m[1];
        if (!expr.includes(':')) continue;
        const [ns, key] = expr.split(':', 2);
        if (ns in enResources && !(key in enResources[ns])) {
          missing.push(`${path.basename(file)} -> EN ${expr}`);
        }
        if (ns in mrResources && !(key in mrResources[ns])) {
          missing.push(`${path.basename(file)} -> MR ${expr}`);
        }
      }
    }

    assert.deepEqual(missing, []);
  });

  it('3. Language switcher updates i18n, persists to localStorage, and translates dynamic statuses/roles', async () => {
    const storage = new Map();
    globalThis.localStorage = {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    };

    await changeAppLanguage('mr');
    assert.equal(i18n.language, 'mr');
    assert.equal(storage.get(LANGUAGE_STORAGE_KEY), 'mr');
    assert.equal(getStatusLabel('pending'), 'प्रलंबित');
    assert.equal(getRoleLabel('veterinarian'), 'पशुवैद्यक');
    assert.equal(getSessionLabel('morning'), 'सकाळ');
    assert.equal(getGenderLabel('female'), 'मादी');

    await changeAppLanguage('en');
    assert.equal(i18n.language, 'en');
    assert.equal(storage.get(LANGUAGE_STORAGE_KEY), 'en');
    assert.equal(getStatusLabel('pending'), 'Pending');
    assert.equal(getRoleLabel('veterinarian'), 'Veterinarian');
  });

  it('4. Fodder categories, medicine categories, units, and symptom options translate cleanly in EN and MR', async () => {
    const fodderExpected = {
      All: 'सर्व',
      'Green Fodder': 'हिरवा चारा',
      'Dry Fodder': 'सुका चारा',
      'Maize Fodder': 'मका चारा',
      Hay: 'वाळलेला गवताचा चारा',
      Silage: 'मुरवलेला चारा',
      Grass: 'गवत',
      'Crop Residue': 'पिकांचे अवशेष',
      Other: 'इतर'
    };

    await changeAppLanguage('mr');
    for (const [enVal, mrVal] of Object.entries(fodderExpected)) {
      assert.equal(getFodderCategoryLabel(enVal), mrVal);
    }
    assert.equal(getMedicineCategoryLabel('Antibiotic'), 'प्रतिजैविक (अँटिबायोटिक)');
    assert.equal(getUnitLabel('kg'), 'किलो');
    assert.equal(getSymptomOptionLabel('Present'), 'आहे');

    await changeAppLanguage('en');
    for (const enVal of Object.keys(fodderExpected)) {
      assert.equal(getFodderCategoryLabel(enVal), enVal);
    }
    assert.equal(getMedicineCategoryLabel('Antibiotic'), 'Antibiotic');
    assert.equal(getUnitLabel('kg'), 'kg');
    assert.equal(getSymptomOptionLabel('Present'), 'Present');
  });
});
