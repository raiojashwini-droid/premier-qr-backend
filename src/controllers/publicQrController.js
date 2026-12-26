import pool from '../config/db.js';
import {
  isValidIsoDate,
  isValidUuidV4,
  maskAccountNumber,
} from '../utils/validators.js';
import {
  generateVerificationReference,
  signVerificationToken,
  verifyVerificationToken,
} from '../utils/verificationTokenHelper.js';
import { generateVerifiedStatementPdfBuffer } from '../utils/statementPdfGenerator.js';

const GENERIC_MISMATCH_MESSAGE =
  'Statement verification failed. Please check the From Date and To Date on your document and try again.';

function extractVerificationToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const headerToken = String(req.headers['x-verification-token'] || '').trim();
  if (headerToken) return headerToken;
  const queryToken = String(req.query?.token || '').trim();
  return queryToken || '';
}

/**
 * GET /api/public/qr/:uniqueToken
 * Exposes ONLY minimum pre-verification fields:
 * - unique_qr_id
 * - account_holder_name
 * - masked_account_number
 * - status
 */
export async function getPublicQrByToken(req, res, next) {
  try {
    const uniqueToken = String(req.params.uniqueToken || '').trim();

    if (!isValidUuidV4(uniqueToken)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Invalid QR code token format.',
      });
    }

    const [rows] = await pool.query(
      `SELECT unique_qr_id, account_holder_name, account_number, status
       FROM qr_records
       WHERE unique_qr_id = ?
       LIMIT 1`,
      [uniqueToken]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'QR record not found.',
      });
    }

    const row = rows[0];
    if (row.status !== 'active') {
      return res.status(410).json({
        success: false,
        code: 'INACTIVE',
        status: 'inactive',
        message: 'This QR code is currently inactive.',
      });
    }

    return res.json({
      success: true,
      data: {
        unique_qr_id: row.unique_qr_id,
        account_holder_name: row.account_holder_name,
        masked_account_number: maskAccountNumber(row.account_number),
        status: row.status,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/public/qr/:uniqueToken/verify
 * Atomic transaction with SELECT ... FOR UPDATE, verification_count increment,
 * verification_logs insertion, and short-lived signed verification token.
 */
export async function verifyPublicQrDates(req, res, next) {
  const uniqueToken = String(req.params.uniqueToken || '').trim();
  const fromDate = String(req.body?.from_date ?? '').trim();
  const toDate = String(req.body?.to_date ?? '').trim();

  if (!isValidUuidV4(uniqueToken)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_TOKEN',
      message: 'Invalid QR code token format.',
    });
  }

  if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate)) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_DATE_FORMAT',
      message: 'Both From Date and To Date must be valid dates in YYYY-MM-DD format.',
    });
  }

  if (fromDate > toDate) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_DATE_RANGE',
      message: 'From Date cannot be later than To Date.',
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Row-level lock ensures concurrent verifications never produce duplicate counts
    const [rows] = await connection.query(
      `SELECT
        id,
        unique_qr_id,
        statement_reference,
        account_holder_name,
        account_number,
        opening_balance,
        closing_balance,
        from_date,
        to_date,
        generated_on,
        status,
        verification_count,
        last_verified_at
       FROM qr_records
       WHERE unique_qr_id = ?
       LIMIT 1
       FOR UPDATE`,
      [uniqueToken]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'QR record not found.',
      });
    }

    const row = rows[0];
    if (row.status !== 'active') {
      await connection.rollback();
      return res.status(410).json({
        success: false,
        code: 'INACTIVE',
        message: 'This QR code is currently inactive.',
      });
    }

    const storedFromDate = String(row.from_date || '').slice(0, 10);
    const storedToDate = String(row.to_date || '').slice(0, 10);

    if (fromDate !== storedFromDate || toDate !== storedToDate) {
      await connection.rollback();
      return res.status(422).json({
        success: false,
        code: 'VERIFICATION_FAILED',
        message: GENERIC_MISMATCH_MESSAGE,
      });
    }

    const nextVerificationNumber = Number(row.verification_count || 0) + 1;
    const verificationReference = generateVerificationReference();

    await connection.query(
      `UPDATE qr_records
       SET verification_count = ?,
           last_verified_at = NOW()
       WHERE id = ?`,
      [nextVerificationNumber, row.id]
    );

    await connection.query(
      `INSERT INTO verification_logs (
        qr_record_id,
        verification_number,
        verification_reference,
        verified_from_date,
        verified_to_date,
        verified_at
      ) VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        row.id,
        nextVerificationNumber,
        verificationReference,
        fromDate,
        toDate,
      ]
    );

    const [updatedRows] = await connection.query(
      'SELECT verification_count, last_verified_at FROM qr_records WHERE id = ? LIMIT 1',
      [row.id]
    );

    await connection.commit();

    const updatedMeta = updatedRows[0];
    const verificationToken = signVerificationToken({
      uniqueQrId: row.unique_qr_id,
      verificationReference,
      verificationNumber: nextVerificationNumber,
      fromDate: storedFromDate,
      toDate: storedToDate,
    });

    return res.json({
      success: true,
      message: 'Statement verification successful.',
      data: {
        account_holder_name: row.account_holder_name,
        masked_account_number: maskAccountNumber(row.account_number),
        opening_balance: row.opening_balance,
        closing_balance: row.closing_balance,
        from_date: storedFromDate,
        to_date: storedToDate,
        generated_on: row.generated_on,
        statement_reference: row.statement_reference,
        verification_status: 'verified',
        verification_count: Number(updatedMeta.verification_count),
        current_verification_number: nextVerificationNumber,
        last_verified_at: updatedMeta.last_verified_at,
        verification_reference: verificationReference,
        verification_token: verificationToken,
      },
    });
  } catch (err) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }
    return next(err);
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

/**
 * GET /api/public/qr/:uniqueToken/statement-pdf
 * Requires valid short-lived signed verification token bound to this QR and log.
 */
export async function downloadVerifiedStatementPdf(req, res, next) {
  try {
    const uniqueToken = String(req.params.uniqueToken || '').trim();

    if (!isValidUuidV4(uniqueToken)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Invalid QR code token format.',
      });
    }

    const verificationToken = extractVerificationToken(req);
    if (!verificationToken) {
      return res.status(401).json({
        success: false,
        code: 'MISSING_VERIFICATION_TOKEN',
        message: 'Verification token is required to download the statement summary PDF.',
      });
    }

    let decoded;
    try {
      decoded = verifyVerificationToken(verificationToken);
    } catch (err) {
      const isExpired = err?.name === 'TokenExpiredError';
      return res.status(401).json({
        success: false,
        code: isExpired ? 'EXPIRED_VERIFICATION_TOKEN' : 'INVALID_VERIFICATION_TOKEN',
        message: isExpired
          ? 'Your verification session has expired. Please verify the statement dates again.'
          : 'Invalid verification token.',
      });
    }

    if (decoded.qr_uuid !== uniqueToken) {
      return res.status(403).json({
        success: false,
        code: 'TOKEN_MISMATCH',
        message: 'Verification token does not match this QR record.',
      });
    }

    const [qrRows] = await pool.query(
      `SELECT
        id,
        unique_qr_id,
        statement_reference,
        account_holder_name,
        account_number,
        opening_balance,
        closing_balance,
        from_date,
        to_date,
        generated_on,
        status,
        verification_count,
        last_verified_at
       FROM qr_records
       WHERE unique_qr_id = ?
       LIMIT 1`,
      [uniqueToken]
    );

    if (qrRows.length === 0) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'QR record not found.',
      });
    }

    const row = qrRows[0];
    if (row.status !== 'active') {
      return res.status(410).json({
        success: false,
        code: 'INACTIVE',
        message: 'This QR code is currently inactive and PDF download is unavailable.',
      });
    }

    const [logRows] = await pool.query(
      `SELECT
        verification_number,
        verification_reference,
        verified_from_date,
        verified_to_date,
        verified_at
       FROM verification_logs
       WHERE qr_record_id = ? AND verification_reference = ?
       LIMIT 1`,
      [row.id, decoded.ver_ref]
    );

    if (logRows.length === 0) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'Verification record could not be confirmed.',
      });
    }

    const log = logRows[0];
    const logFrom = String(log.verified_from_date || '').slice(0, 10);
    const logTo = String(log.verified_to_date || '').slice(0, 10);

    if (logFrom !== decoded.from_date || logTo !== decoded.to_date) {
      return res.status(403).json({
        success: false,
        code: 'TOKEN_MISMATCH',
        message: 'Verification token date range does not match verification log.',
      });
    }

    const pdfBuffer = await generateVerifiedStatementPdfBuffer({
      account_holder_name: row.account_holder_name,
      masked_account_number: maskAccountNumber(row.account_number),
      opening_balance: row.opening_balance,
      closing_balance: row.closing_balance,
      from_date: String(row.from_date || '').slice(0, 10),
      to_date: String(row.to_date || '').slice(0, 10),
      generated_on: row.generated_on,
      statement_reference: row.statement_reference,
      verification_count: Number(row.verification_count || 0),
      current_verification_number: Number(log.verification_number),
      last_verified_at: log.verified_at || row.last_verified_at,
      verification_reference: log.verification_reference,
    });

    const safeRef = String(row.statement_reference || row.unique_qr_id).replace(
      /[^a-zA-Z0-9-_]/g,
      '_'
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="verified-statement-summary-${safeRef}.pdf"`
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
}
