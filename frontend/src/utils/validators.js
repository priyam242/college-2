import { isValidGSTIN } from '../constants';

export function sanitizeMobileDigits(raw) {
  const str = String(raw || '');
  if (str.trim().startsWith('+91')) {
    return str.trim().slice(3).replace(/\D/g, '').slice(0, 10);
  }
  const digits = str.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

export function normalizeIndianPhone(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  let digits = cleaned.replace(/[\s\-().]+/g, '');
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits;
}

export function validateIndianPhone(raw, required = false, label = 'Mobile phone') {
  const cleaned = String(raw || '').trim();
  if (!cleaned) {
    return required ? 'Enter valid 10-digit mobile number (e.g. 8128884549)' : null;
  }
  const digits = normalizeIndianPhone(cleaned);
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return 'Enter valid 10-digit mobile number (e.g. 8128884549)';
  }
  return null;
}

export function validateEmailFormat(email, required = true, label = 'Email address') {
  const val = String(email || '').trim();
  if (!val) return required ? `${label} is required.` : null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
    return `Enter a valid ${label.toLowerCase()} (e.g. name@foundry.com).`;
  }
  return null;
}

export function validateGSTINFormat(raw, required = false) {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) {
    return required ? '15-character Indian GSTIN is required.' : null;
  }
  if (!isValidGSTIN(val)) {
    return 'Enter a valid 15-character Indian GSTIN (e.g. 24AAEFK7650C1ZM).';
  }
  return null;
}

export function validatePANFormat(raw, required = false) {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return required ? 'PAN number is required.' : null;
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(val)) {
    return 'Enter a valid 10-character Indian PAN (e.g. ABCDE1234F).';
  }
  return null;
}

export function validateIndianPincode(raw, required = false) {
  const val = String(raw || '').trim();
  if (!val) return required ? 'PIN Code is required.' : null;
  if (!/^[1-9]\d{5}$/.test(val)) {
    return 'Enter a valid 6-digit Indian PIN code (e.g. 382415).';
  }
  return null;
}

export function validateIFSC(raw, required = false) {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return required ? 'IFSC code is required.' : null;
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(val)) {
    return 'Enter a valid 11-character Indian IFSC code (e.g. SBIN0004125).';
  }
  return null;
}

export function validateUPIId(raw, required = false) {
  const val = String(raw || '').trim();
  if (!val) return required ? 'UPI ID is required.' : null;
  if (!/^[\w.-]{2,}@[a-zA-Z0-9]{2,}$/.test(val)) {
    return 'Enter a valid UPI ID (e.g. khodelpattern@sbi).';
  }
  return null;
}

export function validateBankAccountNo(raw, required = false) {
  const val = String(raw || '').trim().replace(/\s+/g, '');
  if (!val) return required ? 'Bank account number is required.' : null;
  if (!/^\d{6,20}$/.test(val)) {
    return 'Bank account number must contain 6 to 20 digits.';
  }
  return null;
}

export function validateHSNCode(raw, required = false) {
  const val = String(raw || '').trim();
  if (!val) return required ? 'HSN/SAC code is required.' : null;
  if (!/^\d{4,8}$/.test(val)) {
    return 'HSN code must be 4 to 8 digits (e.g. 8480).';
  }
  return null;
}

export function validateHttpUrl(raw, required = false, label = 'URL') {
  const val = String(raw || '').trim();
  if (!val) return required ? `${label} is required.` : null;
  try {
    const parsed = new URL(val);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return `${label} must start with http:// or https://.`;
    }
    return null;
  } catch {
    return `Enter a valid ${label} starting with https:// or http://.`;
  }
}

export function validateMinLength(raw, minLen, label) {
  const val = String(raw || '').trim();
  if (!val) return `${label} is required.`;
  if (val.length < minLen) {
    return `${label} must be at least ${minLen} characters.`;
  }
  return null;
}

export function validatePasswordRule(raw, minLen = 6, label = 'Password', requiredOnly = false) {
  const val = String(raw ?? '');
  if (!val || !val.trim()) {
    return `${label} is required.`;
  }
  if (!requiredOnly && val.length < minLen) {
    return `${label} must be at least ${minLen} characters.`;
  }
  return null;
}

export function validateNumberRange(raw, label, { min = 0.01, max = Infinity, required = true } = {}) {
  const str = String(raw ?? '').trim();
  if (!str) {
    return required ? `${label} is required.` : null;
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return `${label} must be a valid number.`;
  }
  if (num < min) {
    return `${label} must be at least ${min}.`;
  }
  if (num > max) {
    return `${label} cannot exceed ${max}.`;
  }
  return null;
}

/**
 * Evaluate top-to-bottom checks sequentially, stop at the VERY FIRST invalid field,
 * focus its DOM control, and return { field, message } or null when valid.
 */
export function findFirstFieldError(checks, formRefOrRefs = null) {
  for (const item of checks) {
    if (item && item.error) {
      let el = null;
      if (item.ref?.current) {
        el = item.ref.current;
      } else if (formRefOrRefs?.current && typeof formRefOrRefs.current.querySelector === 'function') {
        el = formRefOrRefs.current.querySelector(`[data-field="${item.field}"]`);
      } else if (formRefOrRefs && item.field && formRefOrRefs[item.field]?.current) {
        el = formRefOrRefs[item.field].current;
      }
      if (el && typeof el.focus === 'function') {
        el.focus({ preventScroll: false });
      }
      return { field: item.field, message: item.error };
    }
  }
  return null;
}
