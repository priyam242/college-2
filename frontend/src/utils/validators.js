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

export function validateIndianPhone(raw, required = false) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) {
    return required ? 'Please enter your 10-digit Indian mobile number.' : null;
  }
  const digits = normalizeIndianPhone(cleaned);
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return 'Enter a valid 10-digit Indian mobile number starting with 6-9 (e.g. 9876543210 or +91 9876543210).';
  }
  return null;
}

export function validateEmailFormat(email) {
  const val = String(email || '').trim();
  if (!val) return 'Email address is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
    return 'Enter a valid work email address (e.g. name@foundry.com).';
  }
  return null;
}
