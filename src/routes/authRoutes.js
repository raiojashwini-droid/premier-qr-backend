import { Router } from 'express';
import {
  changePassword,
  demoLogin,
  getDemoCredentials,
  getMe,
  login,
  updateProfile,
} from '../controllers/authController.js';
import { authenticateJwt } from '../middleware/authMiddleware.js';
import { loginRateLimiter } from '../middleware/rateLimitMiddleware.js';

const router = Router();

router.post('/login', loginRateLimiter, login);
router.post('/demo', loginRateLimiter, demoLogin);
router.get('/demo-credentials', loginRateLimiter, getDemoCredentials);
router.get('/me', authenticateJwt, getMe);
router.put('/profile', authenticateJwt, updateProfile);
router.put('/password', authenticateJwt, changePassword);

export default router;
