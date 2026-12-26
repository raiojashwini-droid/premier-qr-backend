import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import pool from '../src/config/db.js';

let server;
let baseUrl;
let adminToken;
let originalAdminName = null;
let passwordChanged = false;

async function request(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

async function runSettingsTests() {
  const passed = [];
  const pass = (label) => {
    passed.push(label);
    console.log(`  [PASS] ${label}`);
  };

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  console.log('\nRunning Settings & Demo Autofill Tests...\n');

  // 1. Demo credentials autofill endpoint returns demo credentials (not admin)
  let demoEmail;
  let demoPassword;
  {
    const res = await request('GET', '/api/auth/demo-credentials');
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    demoEmail = res.json.credentials.email;
    demoPassword = res.json.credentials.password;
    assert.equal(demoEmail, process.env.DEMO_EMAIL.toLowerCase());
    assert.notEqual(demoEmail, process.env.ADMIN_EMAIL.toLowerCase());
    assert.ok(demoPassword);
    pass('1. GET /api/auth/demo-credentials returns demo credentials only');
  }

  // 2. Demo credentials work with manual POST /api/auth/login
  let demoToken;
  {
    const res = await request('POST', '/api/auth/login', {
      body: { email: demoEmail, password: demoPassword },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.user.role, 'demo');
    demoToken = res.json.token;
    pass('2. Demo credentials authenticate via manual POST /api/auth/login');
  }

  // 3. Demo account cannot change shared demo password
  {
    const res = await request('PUT', '/api/auth/password', {
      token: demoToken,
      body: {
        current_password: demoPassword,
        new_password: 'NewDemoPass#2026',
        confirm_password: 'NewDemoPass#2026',
      },
    });
    assert.equal(res.status, 403);
    pass('3. Demo account password change blocked (403)');
  }

  // 4. Admin login + profile update persists in database
  {
    const loginRes = await request('POST', '/api/auth/login', {
      body: {
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      },
    });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.json.token;
    originalAdminName = loginRes.json.user.name;

    const updatedName = 'Premier Studio Admin Updated';
    const updRes = await request('PUT', '/api/auth/profile', {
      token: adminToken,
      body: { name: updatedName },
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.json.user.name, updatedName);
    assert.equal(updRes.json.user.password_hash, undefined);

    const meRes = await request('GET', '/api/auth/me', { token: adminToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.user.name, updatedName);
    pass('4. Profile display name update persists across /api/auth/me');
  }

  // 5. Incorrect current password rejected
  {
    const res = await request('PUT', '/api/auth/password', {
      token: adminToken,
      body: {
        current_password: 'WrongCurrentPassword1!',
        new_password: 'StrongNewPass123!',
        confirm_password: 'StrongNewPass123!',
      },
    });
    assert.equal(res.status, 400);
    pass('5. Incorrect current password rejected (400)');
  }

  // 6. Password confirmation mismatch rejected
  {
    const res = await request('PUT', '/api/auth/password', {
      token: adminToken,
      body: {
        current_password: process.env.ADMIN_PASSWORD,
        new_password: 'StrongNewPass123!',
        confirm_password: 'DifferentPass123!',
      },
    });
    assert.equal(res.status, 400);
    pass('6. Password confirmation mismatch rejected (400)');
  }

  // 7. Weak new password rejected
  {
    const res = await request('PUT', '/api/auth/password', {
      token: adminToken,
      body: {
        current_password: process.env.ADMIN_PASSWORD,
        new_password: 'weak',
        confirm_password: 'weak',
      },
    });
    assert.equal(res.status, 400);
    pass('7. Weak password rejected (400)');
  }

  // 8. Valid password change updates bcrypt hash and works for login
  {
    const tempPassword = 'TempUpdatedPass#2026';
    const changeRes = await request('PUT', '/api/auth/password', {
      token: adminToken,
      body: {
        current_password: process.env.ADMIN_PASSWORD,
        new_password: tempPassword,
        confirm_password: tempPassword,
      },
    });
    assert.equal(changeRes.status, 200);
    passwordChanged = true;

    const newLogin = await request('POST', '/api/auth/login', {
      body: { email: process.env.ADMIN_EMAIL, password: tempPassword },
    });
    assert.equal(newLogin.status, 200);
    adminToken = newLogin.json.token;

    // Restore original admin password
    const restoreRes = await request('PUT', '/api/auth/password', {
      token: adminToken,
      body: {
        current_password: tempPassword,
        new_password: process.env.ADMIN_PASSWORD,
        confirm_password: process.env.ADMIN_PASSWORD,
      },
    });
    assert.equal(restoreRes.status, 200);
    passwordChanged = false;
    pass('8. Admin password change updates hash, authenticates, and restores cleanly');
  }

  console.log(`\nAll ${passed.length}/${passed.length} Settings & Demo Autofill tests PASSED!\n`);
}

runSettingsTests()
  .catch((err) => {
    console.error('\n[FAIL] Settings test failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (originalAdminName && adminToken) {
      await request('PUT', '/api/auth/profile', {
        token: adminToken,
        body: { name: originalAdminName },
      }).catch(() => {});
    }
    if (passwordChanged) {
      console.warn('Warning: admin password may need manual reset.');
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end().catch(() => {});
  });
