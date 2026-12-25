import crypto from 'node:crypto';
import QRCode from 'qrcode';

export function generateUniqueQrId() {
  return crypto.randomUUID();
}

export function generateStatementReference() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `PBQR-${y}${m}${d}-${randomPart}`;
}

export function buildPublicQrUrl(uniqueQrId) {
  const base = (process.env.FRONTEND_URL || 'http://localhost:5174').replace(/\/+$/, '');
  return `${base}/qr/${uniqueQrId}`;
}

const QR_OPTIONS = {
  width: 360,
  margin: 2,
  errorCorrectionLevel: 'M',
  color: {
    dark: '#063865',
    light: '#FFFFFF',
  },
};

export async function generateQrDataUrl(uniqueQrId) {
  const url = buildPublicQrUrl(uniqueQrId);
  return QRCode.toDataURL(url, QR_OPTIONS);
}

export async function generateQrPngBuffer(uniqueQrId) {
  const url = buildPublicQrUrl(uniqueQrId);
  return QRCode.toBuffer(url, { ...QR_OPTIONS, type: 'png' });
}
