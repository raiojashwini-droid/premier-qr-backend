import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import bcrypt from 'bcrypt';
import app from '../src/app.js';
import pool from '../src/config/db.js';
import { isValidUuidV4 } from '../src/utils/validators.js';

let server;
let baseUrl;
const createdQrIds = [];
let tempInactiveUserId = null;

async function request(method, path, { token, body } = {}) {
  const headers = {};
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

async function runTests() {
  const results = [];
  const recordPass = (name) => {
    results.push({ name, passed: true });
    console.log(`  [PASS] ${name}`);
  };

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  console.log('\nRunning Premier Bank QR Studio Phase 2 Integration Tests...\n');

  // 1. Database connection & health check
  {
    const res = await request('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.database, 'connected');
    recordPass('1. Database connection (/api/health)');
  }

  // 2. Admin & demo seed verification
  {
    const [users] = await pool.query(
      'SELECT id, email, role, is_active FROM users WHERE email IN (?, ?)',
      [
        process.env.ADMIN_EMAIL.toLowerCase(),
        process.env.DEMO_EMAIL.toLowerCase(),
      ]
    );
    assert.equal(users.length, 2, 'Expected both admin and demo users to be seeded');
    recordPass('2. Admin and demo seed verified in premierbankqr.users');
  }

  // 3. Login, invalid credentials, demo login, and inactive user block
  let adminToken;
  {
    const invalidRes = await request('POST', '/api/auth/login', {
      body: { email: process.env.ADMIN_EMAIL, password: 'WrongPassword123!' },
    });
    assert.equal(invalidRes.status, 401);

    const loginRes = await request('POST', '/api/auth/login', {
      body: {
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.json.token);
    assert.equal(loginRes.json.user.email, process.env.ADMIN_EMAIL.toLowerCase());
    assert.equal(loginRes.json.user.password_hash, undefined);
    adminToken = loginRes.json.token;

    const demoRes = await request('POST', '/api/auth/demo');
    assert.equal(demoRes.status, 200);
    assert.ok(demoRes.json.token);
    assert.equal(demoRes.json.user.role, 'demo');

    // Inactive user cannot log in
    const inactiveEmail = `inactive_${Date.now()}@premierbankqr.local`;
    const hash = await bcrypt.hash('InactivePass#123', 10);
    const [ins] = await pool.query(
      "INSERT INTO users (name, email, password_hash, role, is_active) VALUES ('Inactive User', ?, ?, 'admin', 0)",
      [inactiveEmail, hash]
    );
    tempInactiveUserId = ins.insertId;

    const inactiveRes = await request('POST', '/api/auth/login', {
      body: { email: inactiveEmail, password: 'InactivePass#123' },
    });
    assert.equal(inactiveRes.status, 403);
    recordPass('3. Login, invalid credentials, demo login, and inactive user block');
  }

  // 4. JWT protected endpoints
  {
    const noAuth = await request('GET', '/api/auth/me');
    assert.equal(noAuth.status, 401);

    const badAuth = await request('GET', '/api/qr', { token: 'invalid.jwt.token' });
    assert.equal(badAuth.status, 401);

    const meRes = await request('GET', '/api/auth/me', { token: adminToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.user.email, process.env.ADMIN_EMAIL.toLowerCase());
    assert.equal(meRes.json.user.password_hash, undefined);
    recordPass('4. JWT protected endpoints (/api/auth/me & /api/qr unauthorized check)');
  }

  // 5. QR creation + backend validation
  let qr1;
  let qr2;
  {
    // Invalid date range (from_date > to_date)
    const badDates = await request('POST', '/api/qr', {
      token: adminToken,
      body: {
        account_holder_name: 'INVALID DATE TEST',
        account_number: '1042150099999',
        opening_balance: '1000.00',
        closing_balance: '1500.00',
        from_date: '2026-12-20',
        to_date: '2026-07-01',
      },
    });
    assert.equal(badDates.status, 400);

    // Invalid decimal
    const badDecimal = await request('POST', '/api/qr', {
      token: adminToken,
      body: {
        account_holder_name: 'INVALID DECIMAL TEST',
        account_number: '1042150099999',
        opening_balance: 'not-a-number',
        closing_balance: '1500.00',
        from_date: '2026-07-01',
        to_date: '2026-12-20',
      },
    });
    assert.equal(badDecimal.status, 400);

    // Valid creation #1
    const create1 = await request('POST', '/api/qr', {
      token: adminToken,
      body: {
        account_holder_name: 'APEX TEXTILES LTD.',
        account_number: '1042150088914',
        opening_balance: '1425850.50',
        closing_balance: '2194320.75',
        from_date: '2026-07-01',
        to_date: '2026-12-20',
      },
    });
    assert.equal(create1.status, 201);
    qr1 = create1.json.record;
    createdQrIds.push(qr1.id);
    assert.ok(isValidUuidV4(qr1.unique_qr_id));
    assert.ok(qr1.statement_reference.startsWith('PBQR-'));
    assert.ok(qr1.public_qr_url.endsWith(`/qr/${qr1.unique_qr_id}`));
    assert.ok(!qr1.public_qr_url.endsWith(`/${qr1.id}`));
    assert.ok(qr1.qr_image_data_url.startsWith('data:image/png;base64,'));

    // Valid creation #2 for pagination/search testing
    const create2 = await request('POST', '/api/qr', {
      token: adminToken,
      body: {
        account_holder_name: 'GREENLEAF AGRO CORP.',
        account_number: '1120045091873',
        opening_balance: '3250000.00',
        closing_balance: '2890450.00',
        from_date: '2026-01-01',
        to_date: '2026-12-10',
      },
    });
    assert.equal(create2.status, 201);
    qr2 = create2.json.record;
    createdQrIds.push(qr2.id);

    recordPass('5. QR creation with UUID v4, statement reference, and input validation');
  }

  // 6. QR editing (UUID preserved)
  {
    const editRes = await request('PUT', `/api/qr/${qr1.id}`, {
      token: adminToken,
      body: {
        account_holder_name: 'APEX TEXTILES & APPARELS LTD.',
        account_number: '1042150088914',
        opening_balance: '1500000.00',
        closing_balance: '2250000.25',
        from_date: '2026-07-01',
        to_date: '2026-12-20',
        status: 'active',
      },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.record.unique_qr_id, qr1.unique_qr_id);
    assert.equal(editRes.json.record.statement_reference, qr1.statement_reference);
    assert.equal(
      editRes.json.record.account_holder_name,
      'APEX TEXTILES & APPARELS LTD.'
    );
    assert.equal(editRes.json.record.closing_balance, '2250000.25');
    recordPass('6. QR editing preserves UUID v4 and updates fields');
  }

  // 7. QR history, search, filter, and pagination
  {
    const searchRes = await request('GET', '/api/qr?q=APEX&page=1&limit=1', {
      token: adminToken,
    });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.records.length, 1);
    assert.equal(searchRes.json.records[0].id, qr1.id);
    assert.ok(searchRes.json.pagination.total >= 1);

    const pageRes = await request('GET', '/api/qr?page=1&limit=1', {
      token: adminToken,
    });
    assert.equal(pageRes.status, 200);
    assert.equal(pageRes.json.records.length, 1);
    assert.ok(pageRes.json.pagination.totalPages >= 2);
    recordPass('7. QR history search, filtering, and pagination');
  }

  // 8. QR activation / deactivation
  {
    const deactivate = await request('PATCH', `/api/qr/${qr2.id}/status`, {
      token: adminToken,
      body: { status: 'inactive' },
    });
    assert.equal(deactivate.status, 200);
    assert.equal(deactivate.json.record.status, 'inactive');

    const reactivate = await request('PATCH', `/api/qr/${qr2.id}/status`, {
      token: adminToken,
    });
    assert.equal(reactivate.status, 200);
    assert.equal(reactivate.json.record.status, 'active');

    // Leave qr2 inactive for public inactive lookup test
    await request('PATCH', `/api/qr/${qr2.id}/status`, {
      token: adminToken,
      body: { status: 'inactive' },
    });
    recordPass('8. QR activation and deactivation (PATCH /api/qr/:id/status)');
  }

  // 9. QR PNG generation
  {
    const pngRes = await request('GET', `/api/qr/${qr1.id}/image`, {
      token: adminToken,
    });
    assert.equal(pngRes.status, 200);
    assert.ok(pngRes.headers.get('content-type').includes('image/png'));
    // Verify PNG magic signature (89 50 4E 47)
    assert.equal(pngRes.buffer[0], 0x89);
    assert.equal(pngRes.buffer[1], 0x50);
    assert.equal(pngRes.buffer[2], 0x4e);
    assert.equal(pngRes.buffer[3], 0x47);
    recordPass('9. QR PNG binary generation (GET /api/qr/:id/image)');
  }

  // 10. Dashboard statistics & recent records
  {
    const statsRes = await request('GET', '/api/dashboard/stats', {
      token: adminToken,
    });
    assert.equal(statsRes.status, 200);
    assert.ok(statsRes.json.stats.totalQrCodes >= 2);
    assert.ok(statsRes.json.stats.activeQrCodes >= 1);
    assert.ok(statsRes.json.stats.inactiveQrCodes >= 1);

    const recentRes = await request('GET', '/api/dashboard/recent-records?limit=5', {
      token: adminToken,
    });
    assert.equal(recentRes.status, 200);
    assert.ok(recentRes.json.records.length >= 2);
    recordPass('10. Dashboard stats and recent records from MySQL');
  }

  // 11 & 12. Public QR lookup + sensitive-data protection
  {
    const invalidToken = await request('GET', '/api/public/qr/not-a-uuid');
    assert.equal(invalidToken.status, 400);
    assert.equal(invalidToken.json.code, 'INVALID_TOKEN');

    const notFound = await request(
      'GET',
      '/api/public/qr/11111111-1111-4111-8111-111111111111'
    );
    assert.equal(notFound.status, 404);
    assert.equal(notFound.json.code, 'NOT_FOUND');

    const inactivePublic = await request('GET', `/api/public/qr/${qr2.unique_qr_id}`);
    assert.equal(inactivePublic.status, 410);
    assert.equal(inactivePublic.json.code, 'INACTIVE');

    const activePublic = await request('GET', `/api/public/qr/${qr1.unique_qr_id}`);
    assert.equal(activePublic.status, 200);
    const data = activePublic.json.data;

    assert.equal(data.account_holder_name, 'APEX TEXTILES & APPARELS LTD.');
    assert.equal(data.status, 'active');
    assert.ok(data.masked_account_number.includes('•'));
    assert.notEqual(data.masked_account_number, '1042150088914');

    // Sensitive fields MUST NOT be exposed
    assert.equal(data.opening_balance, undefined);
    assert.equal(data.closing_balance, undefined);
    assert.equal(data.from_date, undefined);
    assert.equal(data.to_date, undefined);
    assert.equal(data.account_number, undefined);
    assert.equal(data.id, undefined);

    recordPass('11. Public QR lookup (active, inactive, invalid UUID, not found)');
    recordPass('12. Public API sensitive-data protection (no balances/dates/full account)');
  }

  // 13. QR deletion
  {
    for (const id of [...createdQrIds]) {
      const delRes = await request('DELETE', `/api/qr/${id}`, {
        token: adminToken,
      });
      assert.equal(delRes.status, 200);

      const verifyGone = await request('GET', `/api/qr/${id}`, {
        token: adminToken,
      });
      assert.equal(verifyGone.status, 404);
    }
    createdQrIds.length = 0;
    recordPass('13. QR deletion (DELETE /api/qr/:id)');
  }

  console.log(`\nAll ${results.length}/13 Phase 2 integration tests PASSED!\n`);
}

runTests()
  .catch((err) => {
    console.error('\n[FAIL] Test failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (tempInactiveUserId) {
      await pool
        .query('DELETE FROM users WHERE id = ?', [tempInactiveUserId])
        .catch(() => {});
    }
    for (const id of createdQrIds) {
      await pool.query('DELETE FROM qr_records WHERE id = ?', [id]).catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end().catch(() => {});
  });
