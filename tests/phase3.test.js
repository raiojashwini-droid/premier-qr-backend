import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/config/db.js';
import { signVerificationToken } from '../src/utils/verificationTokenHelper.js';

let server;
let baseUrl;
const createdQrIds = [];

async function request(method, path, { token, body, headers: extraHeaders } = {}) {
  const headers = { ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }
  const arrayBuffer = await res.arrayBuffer();
  return {
    status: res.status,
    headers: res.headers,
    buffer: Buffer.from(arrayBuffer),
  };
}

async function runPhase3Tests() {
  const passed = [];
  const pass = (label) => {
    passed.push(label);
    console.log(`  [PASS] ${label}`);
  };

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  console.log('\nRunning Premier Bank QR Studio Phase 3 Integration Tests...\n');

  // Authenticate as admin to set up test QR records
  const loginRes = await request('POST', '/api/auth/login', {
    body: {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    },
  });
  assert.equal(loginRes.status, 200);
  const adminToken = loginRes.json.token;

  // Create primary active QR record
  const createA = await request('POST', '/api/qr', {
    token: adminToken,
    body: {
      account_holder_name: 'PHASE 3 VERIFICATION HOLDER',
      account_number: '1042150099881',
      opening_balance: '125000.50',
      closing_balance: '345890.75',
      from_date: '2026-07-01',
      to_date: '2026-12-20',
    },
  });
  assert.equal(createA.status, 201);
  const qrA = createA.json.record;
  createdQrIds.push(qrA.id);

  // Create second active QR record (for cross-QR token mismatch testing)
  const createB = await request('POST', '/api/qr', {
    token: adminToken,
    body: {
      account_holder_name: 'SECOND QR HOLDER',
      account_number: '1098220011223',
      opening_balance: '50000.00',
      closing_balance: '75000.00',
      from_date: '2026-01-01',
      to_date: '2026-06-30',
    },
  });
  assert.equal(createB.status, 201);
  const qrB = createB.json.record;
  createdQrIds.push(qrB.id);

  // Create third QR record that will be deleted
  const createDel = await request('POST', '/api/qr', {
    token: adminToken,
    body: {
      account_holder_name: 'DELETED QR HOLDER',
      account_number: '1055001122334',
      opening_balance: '10000.00',
      closing_balance: '12000.00',
      from_date: '2026-03-01',
      to_date: '2026-03-31',
    },
  });
  assert.equal(createDel.status, 201);
  const qrDeleted = createDel.json.record;
  await request('DELETE', `/api/qr/${qrDeleted.id}`, { token: adminToken });

  // 1. Incorrect From Date
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2026-07-02', to_date: '2026-12-20' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.json.code, 'VERIFICATION_FAILED');
    assert.ok(!JSON.stringify(res.json).includes('2026-07-01'));
    assert.ok(!JSON.stringify(res.json).includes('125000'));
    pass('Incorrect From Date rejected with generic message and no data leak');
  }

  // 2. Incorrect To Date
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2026-07-01', to_date: '2026-12-21' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.json.code, 'VERIFICATION_FAILED');
    assert.ok(!JSON.stringify(res.json).includes('2026-12-20'));
    pass('Incorrect To Date rejected with generic message and no data leak');
  }

  // 3. Both dates incorrect
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2025-01-01', to_date: '2025-12-31' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.json.code, 'VERIFICATION_FAILED');
    pass('Both dates incorrect rejected');
  }

  // 4. Invalid date format
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '01-07-2026', to_date: '2026-12-20' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.json.code, 'INVALID_DATE_FORMAT');
    pass('Invalid date format rejected (400)');
  }

  // 5. From Date later than To Date
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2026-12-20', to_date: '2026-07-01' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.json.code, 'INVALID_DATE_RANGE');
    pass('From Date later than To Date rejected (400)');
  }

  // 6. Invalid QR token
  {
    const res = await request('POST', '/api/public/qr/not-a-valid-uuid/verify', {
      body: { from_date: '2026-07-01', to_date: '2026-12-20' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.json.code, 'INVALID_TOKEN');
    pass('Invalid QR token rejected (400)');
  }

  // 7. Deleted QR
  {
    const res = await request(
      'POST',
      `/api/public/qr/${qrDeleted.unique_qr_id}/verify`,
      { body: { from_date: '2026-03-01', to_date: '2026-03-31' } }
    );
    assert.equal(res.status, 404);
    assert.equal(res.json.code, 'NOT_FOUND');
    pass('Deleted QR returns 404 NOT_FOUND');
  }

  // 8. Failed attempts did NOT increment verification_count or insert logs
  {
    const [rows] = await pool.query(
      'SELECT verification_count, last_verified_at FROM qr_records WHERE id = ?',
      [qrA.id]
    );
    assert.equal(Number(rows[0].verification_count), 0);
    assert.equal(rows[0].last_verified_at, null);

    const [logs] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM verification_logs WHERE qr_record_id = ?',
      [qrA.id]
    );
    assert.equal(Number(logs[0].cnt), 0);
    pass('Failed attempts never increment verification_count or create logs');
  }

  // 9. Successful verification #1 increments count to 1 and returns safe fields
  let verificationToken1;
  let verificationRef1;
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2026-07-01', to_date: '2026-12-20' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);

    const d = res.json.data;
    assert.equal(d.account_holder_name, 'PHASE 3 VERIFICATION HOLDER');
    assert.ok(d.masked_account_number.includes('•'));
    assert.notEqual(d.masked_account_number, '1042150099881');
    assert.equal(d.opening_balance, '125000.50');
    assert.equal(d.closing_balance, '345890.75');
    assert.equal(d.from_date, '2026-07-01');
    assert.equal(d.to_date, '2026-12-20');
    assert.equal(d.statement_reference, qrA.statement_reference);
    assert.equal(d.verification_status, 'verified');
    assert.equal(d.verification_count, 1);
    assert.equal(d.current_verification_number, 1);
    assert.ok(d.last_verified_at);
    assert.ok(d.verification_reference.startsWith('VER-'));
    assert.ok(d.verification_token);

    // Ensure internal ID and full account number are not leaked
    assert.equal(d.id, undefined);
    assert.equal(d.account_number, undefined);
    assert.equal(d.password_hash, undefined);

    verificationToken1 = d.verification_token;
    verificationRef1 = d.verification_reference;
    pass('Successful verification increments count to 1 with safe payload');
  }

  // 10. Repeat successful verification increments count to 2
  {
    const res = await request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
      body: { from_date: '2026-07-01', to_date: '2026-12-20' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.data.verification_count, 2);
    assert.equal(res.json.data.current_verification_number, 2);
    assert.notEqual(res.json.data.verification_reference, verificationRef1);
    pass('Repeat successful verification increments count to 2');
  }

  // 11. Verification log contains exact number, dates, timestamp, and reference
  {
    const [logs] = await pool.query(
      `SELECT verification_number, verification_reference, verified_from_date, verified_to_date, verified_at
       FROM verification_logs
       WHERE qr_record_id = ?
       ORDER BY verification_number ASC`,
      [qrA.id]
    );
    assert.equal(logs.length, 2);
    assert.equal(Number(logs[0].verification_number), 1);
    assert.equal(logs[0].verification_reference, verificationRef1);
    assert.equal(String(logs[0].verified_from_date).slice(0, 10), '2026-07-01');
    assert.equal(String(logs[0].verified_to_date).slice(0, 10), '2026-12-20');
    assert.ok(logs[0].verified_at);
    assert.equal(Number(logs[1].verification_number), 2);
    pass('verification_logs records exact numbers, dates, timestamps, and references');
  }

  // 12. Concurrent verification requests maintain accurate atomic counts
  {
    const concurrentCount = 5;
    const responses = await Promise.all(
      Array.from({ length: concurrentCount }, () =>
        request('POST', `/api/public/qr/${qrA.unique_qr_id}/verify`, {
          body: { from_date: '2026-07-01', to_date: '2026-12-20' },
        })
      )
    );

    for (const r of responses) {
      assert.equal(r.status, 200);
    }

    const nums = responses
      .map((r) => r.json.data.current_verification_number)
      .sort((a, b) => a - b);
    assert.deepEqual(nums, [3, 4, 5, 6, 7]);

    const [qrRow] = await pool.query(
      'SELECT verification_count FROM qr_records WHERE id = ?',
      [qrA.id]
    );
    assert.equal(Number(qrRow[0].verification_count), 7);
    pass('Concurrent verification requests (5 parallel) produce atomic unique counts [3..7]');
  }

  // 13. Missing verification token blocks PDF access
  {
    const res = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`
    );
    assert.equal(res.status, 401);
    assert.equal(res.json.code, 'MISSING_VERIFICATION_TOKEN');
    pass('Missing verification token blocks PDF download (401)');
  }

  // 14. Invalid verification token blocks PDF access
  {
    const res = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`,
      { token: 'not.a.real.jwt' }
    );
    assert.equal(res.status, 401);
    assert.equal(res.json.code, 'INVALID_VERIFICATION_TOKEN');
    pass('Invalid verification token blocks PDF download (401)');
  }

  // 15. Expired verification token blocks PDF access
  {
    const expiredToken = jwt.sign(
      {
        purpose: 'qr_statement_verification',
        qr_uuid: qrA.unique_qr_id,
        ver_ref: verificationRef1,
        ver_num: 1,
        from_date: '2026-07-01',
        to_date: '2026-12-20',
      },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );

    const res = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`,
      { token: expiredToken }
    );
    assert.equal(res.status, 401);
    assert.equal(res.json.code, 'EXPIRED_VERIFICATION_TOKEN');
    pass('Expired verification token blocks PDF download (401)');
  }

  // 16. Token belonging to another QR is rejected
  {
    const res = await request(
      'GET',
      `/api/public/qr/${qrB.unique_qr_id}/statement-pdf`,
      { token: verificationToken1 }
    );
    assert.equal(res.status, 403);
    assert.equal(res.json.code, 'TOKEN_MISMATCH');
    pass('Token belonging to another QR is rejected (403)');
  }

  // 17. Valid verification token allows PDF download with valid %PDF- signature
  {
    const res = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`,
      { token: verificationToken1 }
    );
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type').includes('application/pdf'));
    assert.ok(
      res.headers
        .get('content-disposition')
        .includes('verified-statement-summary-')
    );
    assert.equal(res.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(res.buffer.length > 1000, 'PDF buffer should contain generated document content');
    pass('Valid verification token downloads valid PDF (%PDF- signature verified)');
  }

  // 18. Inactive QR cannot verify and cannot download PDF even with previously valid token
  {
    await request('PATCH', `/api/qr/${qrA.id}/status`, {
      token: adminToken,
      body: { status: 'inactive' },
    });

    const verifyInactive = await request(
      'POST',
      `/api/public/qr/${qrA.unique_qr_id}/verify`,
      { body: { from_date: '2026-07-01', to_date: '2026-12-20' } }
    );
    assert.equal(verifyInactive.status, 410);
    assert.equal(verifyInactive.json.code, 'INACTIVE');

    const pdfInactive = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`,
      { token: verificationToken1 }
    );
    assert.equal(pdfInactive.status, 410);
    assert.equal(pdfInactive.json.code, 'INACTIVE');
    pass('Inactive QR blocks both verification (410) and PDF download (410)');
  }

  // 19. Forged token with fake verification reference not in DB is rejected
  {
    await request('PATCH', `/api/qr/${qrA.id}/status`, {
      token: adminToken,
      body: { status: 'active' },
    });
    const forgedRefToken = signVerificationToken({
      uniqueQrId: qrA.unique_qr_id,
      verificationReference: 'VER-99999999-FAKE0000',
      verificationNumber: 99,
      fromDate: '2026-07-01',
      toDate: '2026-12-20',
    });

    const res = await request(
      'GET',
      `/api/public/qr/${qrA.unique_qr_id}/statement-pdf`,
      { token: forgedRefToken }
    );
    assert.equal(res.status, 401);
    pass('Signed token with non-existent verification log reference is rejected (401)');
  }

  console.log(`\nAll ${passed.length}/${passed.length} Phase 3 integration tests PASSED!\n`);
}

runPhase3Tests()
  .catch((err) => {
    console.error('\n[FAIL] Phase 3 test failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const id of createdQrIds) {
      await pool.query('DELETE FROM qr_records WHERE id = ?', [id]).catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end().catch(() => {});
  });
