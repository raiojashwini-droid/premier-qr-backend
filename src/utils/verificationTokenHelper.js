import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const VERIFICATION_PURPOSE = 'qr_statement_verification';
const DEFAULT_VERIFICATION_TTL = '5m';

export function generateVerificationReference() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `VER-${y}${m}${d}-${randomPart}`;
}

export function signVerificationToken(
  { uniqueQrId, verificationReference, verificationNumber, fromDate, toDate },
  expiresIn = DEFAULT_VERIFICATION_TTL
) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }

  return jwt.sign(
    {
      purpose: VERIFICATION_PURPOSE,
      qr_uuid: uniqueQrId,
      ver_ref: verificationReference,
      ver_num: verificationNumber,
      from_date: fromDate,
      to_date: toDate,
    },
    secret,
    { expiresIn }
  );
}

export function verifyVerificationToken(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }

  const decoded = jwt.verify(token, secret);
  if (
    !decoded ||
    decoded.purpose !== VERIFICATION_PURPOSE ||
    !decoded.qr_uuid ||
    !decoded.ver_ref ||
    !decoded.from_date ||
    !decoded.to_date
  ) {
    const err = new Error('Invalid verification token payload.');
    err.name = 'JsonWebTokenError';
    throw err;
  }

  return decoded;
}
