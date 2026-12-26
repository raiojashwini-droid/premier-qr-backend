import { Router } from 'express';
import {
  downloadVerifiedStatementPdf,
  getPublicQrByToken,
  verifyPublicQrDates,
} from '../controllers/publicQrController.js';

const router = Router();

// Public QR endpoints — no admin auth required
router.get('/qr/:uniqueToken', getPublicQrByToken);
router.post('/qr/:uniqueToken/verify', verifyPublicQrDates);
router.get('/qr/:uniqueToken/statement-pdf', downloadVerifiedStatementPdf);

export default router;
