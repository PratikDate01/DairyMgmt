import express from 'express';
import os from 'os';
import multer from 'multer';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { MAX_IMAGE_SIZE_BYTES, ALLOWED_IMAGE_MIME_TYPES } from '../utils/imageValidation.js';
import { uploadImage, getUploadedImage, deleteUploadedImage } from '../controllers/uploadController.js';

const router = express.Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      cb(null, safeName);
    }
  }),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
      return cb(new Error('Invalid image format. Only JPG, PNG, and WEBP images are allowed.'));
    }
    cb(null, true);
  }
});

const handleMulterUpload = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          success: false,
          message: 'Maximum image size is 50 MB. Please upload a smaller image.'
        });
      }
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    next();
  });
};

router.post('/image', authMiddleware, handleMulterUpload, uploadImage);
router.get('/image/:id', getUploadedImage);
router.delete('/image/:id', authMiddleware, deleteUploadedImage);

export default router;
