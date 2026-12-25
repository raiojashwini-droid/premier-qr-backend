import { Router } from 'express';
import {
  getDashboardStats,
  getRecentRecords,
} from '../controllers/dashboardController.js';
import { authenticateJwt, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

router.use(authenticateJwt, requireRole('admin', 'demo'));

router.get('/stats', getDashboardStats);
router.get('/recent-records', getRecentRecords);

export default router;
