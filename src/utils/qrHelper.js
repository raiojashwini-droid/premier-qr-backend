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

export function resolvePublicFrontendOrigin() {
  const explicit = String(process.env.PUBLIC_FRONTEND_URL || '').trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }

  const candidates = String(process.env.FRONTEND_URL || 'http://localhost:5174')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  // If FRONTEND_URL holds a comma-separated CORS allowlist, prefer the deployed public URL
  const deployedOrigin = candidates.find(
    (url) => !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)
  );

  return deployedOrigin || candidates[0] || 'http://localhost:5174';
}

export function buildPublicQrUrl(uniqueQrId) {
  const base = resolvePublicFrontendOrigin();
  return `${base}/qr/${uniqueQrId}`;
}

const QR_OPTIONS = {
  width: 512,
  margin: 4,
  errorCorrectionLevel: 'M',
  color: {
    dark: '#000000',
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
