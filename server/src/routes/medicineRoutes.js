import express from 'express';
import os from 'os';
import multer from 'multer';
import {
  createMedicine,
  getMyMedicines,
  getAvailableMedicines,
  getInventorySummary,
  getLowStockMedicines,
  getMedicineById,
  updateMedicine,
  updateStock,
  updateAvailability,
  deactivateMedicine,
  processPrescription
} from '../controllers/medicineController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/roleMiddleware.js';
import { MAX_IMAGE_SIZE_BYTES } from '../utils/imageValidation.js';

const router = express.Router();

const prescriptionUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => cb(null, `rx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
  }),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1 }
});

const optionalMultipartPrescription = (req, res, next) => {
  if (req.is('multipart/form-data')) {
    return prescriptionUpload.single('prescriptionImage')(req, res, (err) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          success: false,
          message: 'Maximum image size is 50 MB. Please upload a smaller image.'
        });
      }
      if (err) {
        return res.status(400).json({ success: false, message: err.message });
      }
      next();
    });
  }
  return next();
};

// Protect all medicine routes with authMiddleware
router.use(authMiddleware);

// Process Prescription Search (Farmer, Medical Provider, Admin)
router.post('/process-prescription', requireRole('farmer', 'medicalProvider', 'admin'), optionalMultipartPrescription, processPrescription);

// 1. Create Medicine (Medical Provider and Admin)
router.post('/', requireRole('medicalProvider', 'admin'), createMedicine);

// 2. Get My Medicines Inventory (Medical Provider and Admin)
router.get('/my', requireRole('medicalProvider', 'admin'), getMyMedicines);

// 3. Public Read-Only Catalog (Farmer, Medical Provider, Admin)
router.get('/available', requireRole('farmer', 'medicalProvider', 'admin'), getAvailableMedicines);

// 4. Inventory Summary (Medical Provider, Admin)
router.get('/summary', requireRole('medicalProvider', 'admin'), getInventorySummary);

// 5. Low Stock Medicines (Medical Provider and Admin)
router.get('/low-stock', requireRole('medicalProvider', 'admin'), getLowStockMedicines);

// 6. Get Medicine By ID (Medical Provider, Farmer, Admin)
router.get('/:medicineId', requireRole('medicalProvider', 'farmer', 'admin'), getMedicineById);

// 7. Update Medicine Details (Medical Provider and Admin)
router.patch('/:medicineId', requireRole('medicalProvider', 'admin'), updateMedicine);

// 8. Update Stock (Medical Provider and Admin)
router.patch('/:medicineId/stock', requireRole('medicalProvider', 'admin'), updateStock);

// 9. Update Availability (Medical Provider and Admin)
router.patch('/:medicineId/availability', requireRole('medicalProvider', 'admin'), updateAvailability);

// 10. Deactivate Medicine (Medical Provider and Admin)
router.patch('/:medicineId/deactivate', requireRole('medicalProvider', 'admin'), deactivateMedicine);

export default router;
