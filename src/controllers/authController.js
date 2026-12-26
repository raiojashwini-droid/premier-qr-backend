import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { isValidEmail } from '../utils/validators.js';

const SALT_ROUNDS = 12;

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
  );
}

function toSafeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
  };
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'New password must be at least 8 characters long.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'New password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

export async function login(req, res, next) {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({
        success: false,
        message: 'Valid email and password are required.',
      });
    }

    const [rows] = await pool.query(
      'SELECT id, name, email, password_hash, role, is_active, created_at FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Account is inactive. Please contact an administrator.',
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = signToken(user);
    return res.json({
      success: true,
      token,
      user: toSafeUser(user),
    });
  } catch (err) {
    return next(err);
  }
}

export async function demoLogin(_req, res, next) {
  try {
    if (process.env.ENABLE_DEMO_LOGIN !== 'true' || !process.env.DEMO_EMAIL) {
      return res.status(403).json({
        success: false,
        message: 'Demo access is disabled in this environment.',
      });
    }

    const demoEmail = process.env.DEMO_EMAIL.trim().toLowerCase();
    const [rows] = await pool.query(
      "SELECT id, name, email, role, is_active, created_at FROM users WHERE email = ? AND role = 'demo' LIMIT 1",
      [demoEmail]
    );

    if (rows.length === 0 || !rows[0].is_active) {
      return res.status(403).json({
        success: false,
        message: 'Demo account is not available.',
      });
    }

    const user = rows[0];
    const token = signToken(user);

    return res.json({
      success: true,
      token,
      user: toSafeUser(user),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Returns only the configured demo account email & password for login form autofill.
 * Never returns administrator credentials or production secrets.
 */
export async function getDemoCredentials(_req, res, next) {
  try {
    if (
      process.env.ENABLE_DEMO_LOGIN !== 'true' ||
      !process.env.DEMO_EMAIL ||
      !process.env.DEMO_PASSWORD
    ) {
      return res.status(403).json({
        success: false,
        message: 'Demo access is not enabled.',
      });
    }

    const demoEmail = process.env.DEMO_EMAIL.trim().toLowerCase();
    const [rows] = await pool.query(
      "SELECT id, is_active FROM users WHERE email = ? AND role = 'demo' LIMIT 1",
      [demoEmail]
    );

    if (rows.length === 0 || !rows[0].is_active) {
      return res.status(403).json({
        success: false,
        message: 'Demo account is currently unavailable.',
      });
    }

    return res.json({
      success: true,
      credentials: {
        email: demoEmail,
        password: process.env.DEMO_PASSWORD,
      },
    });
  } catch (err) {
    return next(err);
  }
}

export async function getMe(req, res) {
  return res.json({
    success: true,
    user: req.user,
  });
}

export async function updateProfile(req, res, next) {
  try {
    const name = String(req.body?.name ?? '').trim();

    if (!name) {
      return res.status(400).json({
        success: false,
        message: 'Display name is required.',
      });
    }

    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({
        success: false,
        message: 'Display name must be between 2 and 120 characters.',
      });
    }

    await pool.query('UPDATE users SET name = ? WHERE id = ?', [
      name,
      req.user.id,
    ]);

    const [rows] = await pool.query(
      'SELECT id, name, email, role, is_active, created_at FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );

    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: toSafeUser(rows[0]),
    });
  } catch (err) {
    return next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    if (req.user.role === 'demo') {
      return res.status(403).json({
        success: false,
        message: 'Password changes are disabled for the shared demo account.',
      });
    }

    const currentPassword = String(req.body?.current_password ?? '');
    const newPassword = String(req.body?.new_password ?? '');
    const confirmPassword = String(req.body?.confirm_password ?? '');

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password, new password, and confirmation are required.',
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password and confirmation do not match.',
      });
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return res.status(400).json({
        success: false,
        message: strengthError,
      });
    }

    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from your current password.',
      });
    }

    const [rows] = await pool.query(
      'SELECT id, password_hash FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Account not found.',
      });
    }

    const matches = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!matches) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.',
      });
    }

    const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [
      newHash,
      req.user.id,
    ]);

    return res.json({
      success: true,
      message: 'Password updated successfully.',
    });
  } catch (err) {
    return next(err);
  }
}
