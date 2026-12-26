import pool from '../config/db.js';
import {
  buildPublicQrUrl,
  generateQrDataUrl,
  generateQrPngBuffer,
  generateStatementReference,
  generateUniqueQrId,
} from '../utils/qrHelper.js';
import {
  isValidPositiveInt,
  validateQrPayload,
} from '../utils/validators.js';

const SORTABLE_COLUMNS = {
  created_at: 'created_at',
  updated_at: 'updated_at',
  generated_on: 'generated_on',
  account_holder_name: 'account_holder_name',
  account_number: 'account_number',
  verification_count: 'verification_count',
  status: 'status',
};

function formatQrRecord(row) {
  return {
    id: row.id,
    unique_qr_id: row.unique_qr_id,
    statement_reference: row.statement_reference,
    account_holder_name: row.account_holder_name,
    account_number: row.account_number,
    opening_balance: row.opening_balance,
    closing_balance: row.closing_balance,
    from_date: row.from_date,
    to_date: row.to_date,
    generated_on: row.generated_on,
    status: row.status,
    verification_count: Number(row.verification_count || 0),
    last_verified_at: row.last_verified_at,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    public_qr_url: buildPublicQrUrl(row.unique_qr_id),
  };
}

export async function createQrRecord(req, res, next) {
  try {
    const { errors, data } = validateQrPayload(req.body || {});
    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed. Please review the submitted fields.',
        errors,
      });
    }

    const uniqueQrId = generateUniqueQrId();
    const statementReference = generateStatementReference();

    const [result] = await pool.query(
      `INSERT INTO qr_records (
        unique_qr_id,
        statement_reference,
        account_holder_name,
        account_number,
        opening_balance,
        closing_balance,
        from_date,
        to_date,
        status,
        created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      [
        uniqueQrId,
        statementReference,
        data.account_holder_name,
        data.account_number,
        data.opening_balance,
        data.closing_balance,
        data.from_date,
        data.to_date,
        req.user.id,
      ]
    );

    const [rows] = await pool.query(
      'SELECT * FROM qr_records WHERE id = ? LIMIT 1',
      [result.insertId]
    );

    const record = formatQrRecord(rows[0]);
    const qrImageDataUrl = await generateQrDataUrl(record.unique_qr_id);

    return res.status(201).json({
      success: true,
      message: 'Dynamic QR code created successfully.',
      record: {
        ...record,
        qr_image_data_url: qrImageDataUrl,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function listQrRecords(req, res, next) {
  try {
    const search = String(req.query.q || req.query.search || '').trim();
    const status = String(req.query.status || 'all').trim().toLowerCase();
    const sortBy = SORTABLE_COLUMNS[req.query.sortBy] || 'updated_at';
    const sortOrder =
      String(req.query.sortOrder || 'desc').toLowerCase() === 'asc'
        ? 'ASC'
        : 'DESC';

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10)
    );
    const offset = (page - 1) * limit;

    const whereClauses = [];
    const params = [];

    if (status === 'active' || status === 'inactive') {
      whereClauses.push('status = ?');
      params.push(status);
    }

    if (search) {
      const likeTerm = `%${search}%`;
      whereClauses.push(
        '(account_holder_name LIKE ? OR account_number LIKE ? OR unique_qr_id LIKE ? OR statement_reference LIKE ?)'
      );
      params.push(likeTerm, likeTerm, likeTerm, likeTerm);
    }

    const whereSql =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM qr_records ${whereSql}`,
      params
    );
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await pool.query(
      `SELECT * FROM qr_records ${whereSql} ORDER BY ${sortBy} ${sortOrder}, id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      success: true,
      records: rows.map(formatQrRecord),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getQrRecordById(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidPositiveInt(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid QR record ID.',
      });
    }

    const [rows] = await pool.query(
      'SELECT * FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'QR record not found.',
      });
    }

    const record = formatQrRecord(rows[0]);
    const qrImageDataUrl = await generateQrDataUrl(record.unique_qr_id);

    return res.json({
      success: true,
      record: {
        ...record,
        qr_image_data_url: qrImageDataUrl,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateQrRecord(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidPositiveInt(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid QR record ID.',
      });
    }

    const [existing] = await pool.query(
      'SELECT id, status FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'QR record not found.',
      });
    }

    const { errors, data } = validateQrPayload(req.body || {}, {
      allowStatus: true,
    });
    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed. Please review the submitted fields.',
        errors,
      });
    }

    const nextStatus = data.status || existing[0].status;

    // UUID (unique_qr_id) and statement_reference are preserved on update
    await pool.query(
      `UPDATE qr_records
       SET account_holder_name = ?,
           account_number = ?,
           opening_balance = ?,
           closing_balance = ?,
           from_date = ?,
           to_date = ?,
           status = ?
       WHERE id = ?`,
      [
        data.account_holder_name,
        data.account_number,
        data.opening_balance,
        data.closing_balance,
        data.from_date,
        data.to_date,
        nextStatus,
        Number(id),
      ]
    );

    const [rows] = await pool.query(
      'SELECT * FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    const record = formatQrRecord(rows[0]);
    const qrImageDataUrl = await generateQrDataUrl(record.unique_qr_id);

    return res.json({
      success: true,
      message: 'QR record updated successfully.',
      record: {
        ...record,
        qr_image_data_url: qrImageDataUrl,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateQrStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidPositiveInt(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid QR record ID.',
      });
    }

    const [existing] = await pool.query(
      'SELECT id, status FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'QR record not found.',
      });
    }

    let nextStatus;
    if (req.body?.status !== undefined) {
      const requested = String(req.body.status).trim().toLowerCase();
      if (requested !== 'active' && requested !== 'inactive') {
        return res.status(400).json({
          success: false,
          message: 'Status must be either active or inactive.',
        });
      }
      nextStatus = requested;
    } else {
      nextStatus = existing[0].status === 'active' ? 'inactive' : 'active';
    }

    await pool.query('UPDATE qr_records SET status = ? WHERE id = ?', [
      nextStatus,
      Number(id),
    ]);

    const [rows] = await pool.query(
      'SELECT * FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    return res.json({
      success: true,
      message: `QR record marked as ${nextStatus}.`,
      record: formatQrRecord(rows[0]),
    });
  } catch (err) {
    return next(err);
  }
}

export async function deleteQrRecord(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidPositiveInt(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid QR record ID.',
      });
    }

    const [result] = await pool.query('DELETE FROM qr_records WHERE id = ?', [
      Number(id),
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'QR record not found.',
      });
    }

    return res.json({
      success: true,
      message: 'QR record deleted successfully.',
    });
  } catch (err) {
    return next(err);
  }
}

export async function downloadQrImage(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidPositiveInt(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid QR record ID.',
      });
    }

    const [rows] = await pool.query(
      'SELECT unique_qr_id, statement_reference FROM qr_records WHERE id = ? LIMIT 1',
      [Number(id)]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'QR record not found.',
      });
    }

    const { unique_qr_id: uniqueQrId, statement_reference: ref } = rows[0];
    const pngBuffer = await generateQrPngBuffer(uniqueQrId);
    const safeFilename = `premier-qr-${String(ref || uniqueQrId).replace(/[^a-zA-Z0-9-_]/g, '_')}.png`;

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pngBuffer);
  } catch (err) {
    return next(err);
  }
}
