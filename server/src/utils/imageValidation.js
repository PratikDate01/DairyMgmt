import fs from 'fs';

export const MAX_IMAGE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Inspects the first 16 bytes of a Buffer to verify genuine image magic bytes
 * (JPEG, PNG, WEBP) and reject spoofed extensions, executables, or PDFs.
 */
export const detectImageMimeFromHeader = (headerBuffer) => {
  if (!headerBuffer || headerBuffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (headerBuffer[0] === 0xff && headerBuffer[1] === 0xd8 && headerBuffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47
  if (
    headerBuffer[0] === 0x89 &&
    headerBuffer[1] === 0x50 &&
    headerBuffer[2] === 0x4e &&
    headerBuffer[3] === 0x47
  ) {
    return 'image/png';
  }

  // WEBP: RIFF....WEBP
  if (
    headerBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    headerBuffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
};

/**
 * Validates an image file on disk (streaming header check + size check).
 * Avoids loading up to 50 MB into memory just to validate magic bytes.
 */
export const validateImageFileOnDisk = async (filePath, fileSize) => {
  if (!fileSize || fileSize < 16) {
    throw new Error('Image file is empty or too small to be a valid image.');
  }
  if (fileSize > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Maximum image size is 50 MB. Please upload a smaller image.');
  }

  const fd = await fs.promises.open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await fd.read(header, 0, 16, 0);
    if (bytesRead < 12) {
      throw new Error('Corrupted or truncated image file.');
    }
    const detectedMime = detectImageMimeFromHeader(header);
    if (!detectedMime) {
      throw new Error('Invalid image format. Only genuine JPG, PNG, and WEBP images are supported.');
    }
    return { valid: true, mimeType: detectedMime };
  } finally {
    await fd.close();
  }
};
