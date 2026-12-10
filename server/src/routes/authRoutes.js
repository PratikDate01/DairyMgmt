import express from 'express';
import { checkEmail, register, requestOTP, verifyOTP, getMe, switchRole, googleAuth, updateMyLocation } from '../controllers/authController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/check-email', checkEmail);
router.post('/register', register);
router.post('/request-otp', requestOTP);
router.post('/verify-otp', verifyOTP);
router.post('/google', googleAuth);
router.get('/me', authMiddleware, getMe);
router.post('/switch-role', authMiddleware, switchRole);
router.put('/location', authMiddleware, updateMyLocation);

export default router;
