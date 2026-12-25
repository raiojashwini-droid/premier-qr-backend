import 'dotenv/config';
import bcrypt from 'bcrypt';
import pool from '../config/db.js';

const SALT_ROUNDS = 12;

async function upsertUser({ name, email, password, role }) {
  const normalizedEmail = email.trim().toLowerCase();
  const [existing] = await pool.query(
    'SELECT id, email, role FROM users WHERE email = ? LIMIT 1',
    [normalizedEmail]
  );

  if (existing.length > 0) {
    console.log(`User already exists (${role}): ${normalizedEmail}`);
    return existing[0];
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const [result] = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES (?, ?, ?, ?, 1)`,
    [name.trim(), normalizedEmail, passwordHash, role]
  );

  console.log(`Seeded ${role} user: ${normalizedEmail} (id=${result.insertId})`);
  return { id: result.insertId, email: normalizedEmail, role };
}

async function seed() {
  const adminName = process.env.ADMIN_NAME;
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminName || !adminEmail || !adminPassword) {
    throw new Error(
      'Missing ADMIN_NAME, ADMIN_EMAIL, or ADMIN_PASSWORD environment variables.'
    );
  }

  await upsertUser({
    name: adminName,
    email: adminEmail,
    password: adminPassword,
    role: 'admin',
  });

  if (process.env.ENABLE_DEMO_LOGIN === 'true') {
    const demoName = process.env.DEMO_NAME;
    const demoEmail = process.env.DEMO_EMAIL;
    const demoPassword = process.env.DEMO_PASSWORD;

    if (!demoName || !demoEmail || !demoPassword) {
      throw new Error(
        'ENABLE_DEMO_LOGIN is true, but DEMO_NAME, DEMO_EMAIL, or DEMO_PASSWORD is missing.'
      );
    }

    await upsertUser({
      name: demoName,
      email: demoEmail,
      password: demoPassword,
      role: 'demo',
    });
  }

  console.log('Database seeding completed.');
}

seed()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error('Seed failed:', err.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
