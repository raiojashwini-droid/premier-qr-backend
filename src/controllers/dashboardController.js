import pool from '../config/db.js';
import { buildPublicQrUrl } from '../utils/qrHelper.js';

export async function getDashboardStats(_req, res, next) {
  try {
    const [rows] = await pool.query(`
      SELECT
        COUNT(*) AS totalQrCodes,
        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS activeQrCodes,
        COALESCE(SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END), 0) AS inactiveQrCodes,
        COALESCE(SUM(verification_count), 0) AS totalVerifications
      FROM qr_records
    `);

    const stats = rows[0] || {};
    return res.json({
      success: true,
      stats: {
        totalQrCodes: Number(stats.totalQrCodes || 0),
        activeQrCodes: Number(stats.activeQrCodes || 0),
        inactiveQrCodes: Number(stats.inactiveQrCodes || 0),
        totalVerifications: Number(stats.totalVerifications || 0),
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getRecentRecords(req, res, next) {
  try {
    const limit = Math.min(
      20,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 6)
    );

    const [rows] = await pool.query(
      `SELECT
        id,
        unique_qr_id,
        statement_reference,
        account_holder_name,
        account_number,
        from_date,
        to_date,
        generated_on,
        status,
        verification_count,
        last_verified_at,
        created_at,
        updated_at
       FROM qr_records
       ORDER BY updated_at DESC, id DESC
       LIMIT ?`,
      [limit]
    );

    return res.json({
      success: true,
      records: rows.map((row) => ({
        ...row,
        verification_count: Number(row.verification_count || 0),
        public_qr_url: buildPublicQrUrl(row.unique_qr_id),
      })),
    });
  } catch (err) {
    return next(err);
  }
}
