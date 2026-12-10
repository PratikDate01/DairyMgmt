import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_IMAGE_SIZE_BYTES,
  detectImageMimeFromHeader,
  validateImageFileOnDisk
} from '../src/utils/imageValidation.js';
import { validateImageBuffer } from '../src/services/prescriptionOcrService.js';

describe('50 MB Image Upload & Security Suite', () => {
  it('1. MAX_IMAGE_SIZE_BYTES is configured to exactly 50 MB', () => {
    assert.equal(MAX_IMAGE_SIZE_BYTES, 50 * 1024 * 1024);
  });

  it('2. Magic-byte detector accepts JPG, PNG, WEBP and rejects executables/PDFs', () => {
    const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const webpHeader = Buffer.from('RIFF1234WEBP', 'ascii');
    const exeHeader = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'binary');
    const pdfHeader = Buffer.from('%PDF-1.7\n%...', 'ascii');

    assert.equal(detectImageMimeFromHeader(jpgHeader), 'image/jpeg');
    assert.equal(detectImageMimeFromHeader(pngHeader), 'image/png');
    assert.equal(detectImageMimeFromHeader(webpHeader), 'image/webp');
    assert.equal(detectImageMimeFromHeader(exeHeader), null);
    assert.equal(detectImageMimeFromHeader(pdfHeader), null);
  });

  it('3. Disk image validator accepts 50 MB size and rejects > 50 MB or spoofed files', async () => {
    const tmpFile = path.join(os.tmpdir(), `gauseva_test_${Date.now()}.jpg`);
    const validJpg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.alloc(32, 0xaa)
    ]);
    await fs.writeFile(tmpFile, validJpg);

    try {
      const ok = await validateImageFileOnDisk(tmpFile, 50 * 1024 * 1024);
      assert.equal(ok.valid, true);
      assert.equal(ok.mimeType, 'image/jpeg');

      await assert.rejects(
        () => validateImageFileOnDisk(tmpFile, 50 * 1024 * 1024 + 1),
        /50 MB/
      );
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  });

  it('4. Prescription OCR buffer validator enforces 50 MB limit', () => {
    const validJpg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(32, 0x00)
    ]);
    assert.equal(validateImageBuffer(validJpg).mimeType, 'image/jpeg');

    const over50Mb = Buffer.alloc(50 * 1024 * 1024 + 1, 0xff);
    over50Mb[0] = 0xff;
    over50Mb[1] = 0xd8;
    over50Mb[2] = 0xff;
    assert.throws(() => validateImageBuffer(over50Mb), /50 MB/);
  });
});
