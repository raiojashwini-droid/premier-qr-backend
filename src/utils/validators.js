const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const DECIMAL_REGEX = /^-?\d{1,16}(\.\d{1,2})?$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidUuidV4(value) {
  return typeof value === 'string' && UUID_V4_REGEX.test(value.trim());
}

export function isValidEmail(value) {
  return typeof value === 'string' && EMAIL_REGEX.test(value.trim());
}

export function isValidPositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 && String(num) === String(value).trim();
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_REGEX.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidDecimal(value) {
  if (value === null || value === undefined) return false;
  const str = String(value).trim();
  if (!str || !DECIMAL_REGEX.test(str)) return false;
  return Number.isFinite(Number(str));
}

export function maskAccountNumber(accountNumber) {
  const clean = String(accountNumber || '').trim();
  if (!clean) return '••••••••';
  if (clean.length <= 6) {
    return `${clean.slice(0, 2)}${'•'.repeat(Math.max(2, clean.length - 2))}`;
  }
  const start = clean.slice(0, 4);
  const end = clean.slice(-4);
  const maskedMiddle = '•'.repeat(Math.max(4, clean.length - 8));
  return `${start}${maskedMiddle}${end}`;
}

export function validateQrPayload(body, { allowStatus = false } = {}) {
  const errors = [];

  const accountHolderName = String(body.account_holder_name ?? '').trim();
  const accountNumber = String(body.account_number ?? '').trim();
  const openingBalance = body.opening_balance;
  const closingBalance = body.closing_balance;
  const fromDate = String(body.from_date ?? '').trim();
  const toDate = String(body.to_date ?? '').trim();
  const status = body.status !== undefined ? String(body.status).trim().toLowerCase() : undefined;

  if (!accountHolderName) {
    errors.push({ field: 'account_holder_name', message: 'Account holder name is required.' });
  } else if (accountHolderName.length < 3 || accountHolderName.length > 150) {
    errors.push({
      field: 'account_holder_name',
      message: 'Account holder name must be between 3 and 150 characters.',
    });
  }

  if (!accountNumber) {
    errors.push({ field: 'account_number', message: 'Account number is required.' });
  } else if (accountNumber.length < 6 || accountNumber.length > 64) {
    errors.push({
      field: 'account_number',
      message: 'Account number must be between 6 and 64 characters.',
    });
  }

  if (!isValidDecimal(openingBalance)) {
    errors.push({
      field: 'opening_balance',
      message: 'Opening balance must be a valid decimal amount (up to 2 decimal places).',
    });
  }

  if (!isValidDecimal(closingBalance)) {
    errors.push({
      field: 'closing_balance',
      message: 'Closing balance must be a valid decimal amount (up to 2 decimal places).',
    });
  }

  if (!isValidIsoDate(fromDate)) {
    errors.push({
      field: 'from_date',
      message: 'From Date must be a valid date in YYYY-MM-DD format.',
    });
  }

  if (!isValidIsoDate(toDate)) {
    errors.push({
      field: 'to_date',
      message: 'To Date must be a valid date in YYYY-MM-DD format.',
    });
  }

  if (isValidIsoDate(fromDate) && isValidIsoDate(toDate) && fromDate > toDate) {
    errors.push({
      field: 'to_date',
      message: 'From Date cannot be greater than To Date.',
    });
  }

  if (allowStatus && status !== undefined && status !== 'active' && status !== 'inactive') {
    errors.push({
      field: 'status',
      message: 'Status must be either active or inactive.',
    });
  }

  return {
    errors,
    data: {
      account_holder_name: accountHolderName,
      account_number: accountNumber,
      opening_balance: isValidDecimal(openingBalance)
        ? Number(String(openingBalance).trim()).toFixed(2)
        : null,
      closing_balance: isValidDecimal(closingBalance)
        ? Number(String(closingBalance).trim()).toFixed(2)
        : null,
      from_date: fromDate,
      to_date: toDate,
      ...(allowStatus && status !== undefined ? { status } : {}),
    },
  };
}
