import { Router } from 'express';
import {
  createQrRecord,
  deleteQrRecord,
  downloadQrImage,
  getQrRecordById,
  listQrRecords,
  updateQrRecord,
  updateQrStatus,
} from '../controllers/qrController.js';
import { authenticateJwt, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

// All QR management routes require valid JWT and authorized role
router.use(authenticateJwt, requireRole('admin', 'demo'));

router.post('/', createQrRecord);
router.get('/', listQrRecords);
router.get('/:id', getQrRecordById);
router.put('/:id', updateQrRecord);
router.patch('/:id/status', updateQrStatus);
router.delete('/:id', deleteQrRecord);
router.get('/:id/image', downloadQrImage);

export default router;
