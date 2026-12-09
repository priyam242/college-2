export const KPC_BRAND = {
  name: 'Khodel Pattern Craft',
  initials: 'KPC',
  tagline: 'Manufacturer of Wooden & Metallic Patterns',
  address: 'L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415, Gujarat',
  phoneLandline: '079-22971570',
  phoneMobile: '+91 9979231737',
  email: 'info@khodelpattern.com',
  gstin: '24AAEFK7650C1ZM',
  stateCode: '24',
  stateName: 'Gujarat',
};

export const INDIAN_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGSTIN(val) {
  const clean = (val || '').trim().toUpperCase();
  if (!clean) return true;
  if (!GSTIN_REGEX.test(clean)) return false;
  return INDIAN_STATES.some((s) => s.code === clean.slice(0, 2));
}

export function resolvePlaceOfSupplyClient(gstin, fallbackCode = '24', fallbackName = 'Gujarat') {
  const clean = (gstin || '').trim().toUpperCase();
  if (clean.length >= 2) {
    const match = INDIAN_STATES.find((s) => s.code === clean.slice(0, 2));
    if (match) return { code: match.code, name: match.name };
  }
  const byCode = INDIAN_STATES.find((s) => s.code === String(fallbackCode || '').padStart(2, '0'));
  if (byCode) return { code: byCode.code, name: byCode.name };
  const byName = INDIAN_STATES.find(
    (s) => s.name.toLowerCase() === String(fallbackName || '').trim().toLowerCase()
  );
  if (byName) return { code: byName.code, name: byName.name };
  return { code: '24', name: 'Gujarat' };
}

export function computeGstSplit(subtotalInr, placeCode = '24') {
  const subtotal = Math.round(Number(subtotalInr || 0) * 100) / 100;
  const code = String(placeCode || '24').padStart(2, '0');
  const st = INDIAN_STATES.find((s) => s.code === code) || { code: '24', name: 'Gujarat' };
  const isIntra = st.code === '24';
  const cgst = isIntra ? Math.round(subtotal * 0.09 * 100) / 100 : 0;
  const sgst = isIntra ? Math.round(subtotal * 0.09 * 100) / 100 : 0;
  const igst = isIntra ? 0 : Math.round(subtotal * 0.18 * 100) / 100;
  return {
    place_of_supply_code: st.code,
    place_of_supply_state: st.name,
    tax_type: isIntra ? 'INTRA_STATE_CGST_SGST' : 'INTER_STATE_IGST',
    cgst_inr: cgst,
    sgst_inr: sgst,
    igst_inr: igst,
    total_inr: Math.round((subtotal + cgst + sgst + igst) * 100) / 100,
  };
}

export function amountToIndianWords(num) {
  const value = Math.round(Number(num || 0));
  if (!Number.isFinite(value) || value <= 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`);
  const threeDigits = (n) => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${h ? `${ones[h]} Hundred` : ''}${h && rem ? ' ' : ''}${rem ? twoDigits(rem) : ''}`;
  };
  let n = value;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const parts = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return `${parts.join(' ').trim()} Rupees Only`;
}

export const PRE_MACHINING_STAGES = [
  'ORDER_CREATED',
  'ORDER_CONFIRMED',
  'CAD_CAM_LAYOUT',
];

export const PRODUCTION_STAGES = [
  { key: 'ORDER_CREATED', label: 'Order Created', short: 'Created', pct: 5 },
  { key: 'ORDER_CONFIRMED', label: 'Order Confirmed', short: 'Confirmed', pct: 10 },
  { key: 'CAD_CAM_LAYOUT', label: '1. CAD/CAM & Layout', short: 'CAD/CAM', pct: 20 },
  { key: 'WOOD_CNC_MACHINING', label: '2. Wood / CNC Billet Machining', short: 'Machining', pct: 40 },
  { key: 'CORE_BOX_DOWEL_ASSEMBLY', label: '3. Core Box & Dowel Pin Assembly', short: 'Core & Dowels', pct: 58 },
  { key: 'PUTTY_SANDING_PATTERN_COAT', label: '4. Putty, Sanding & Pattern Coat', short: 'Finishing Coat', pct: 72 },
  { key: 'DIMENSIONAL_QC_INSPECTION', label: '5. Dimensional QC Inspection', short: 'Dim. QC', pct: 84 },
  { key: 'READY_FOR_DISPATCH', label: '6. Ready for Dispatch', short: 'Ready', pct: 90 },
  { key: 'SHIPPED_IN_TRANSIT', label: 'Shipped / In Transit', short: 'Shipped', pct: 95 },
  { key: 'DELIVERED_ACCEPTED', label: 'Delivered & Accepted', short: 'Delivered', pct: 97 },
  { key: 'ORDER_COMPLETED', label: 'Order Completed', short: 'Completed', pct: 100 },
];

export const STAGE_LABEL_MAP = PRODUCTION_STAGES.reduce((acc, s) => {
  acc[s.key] = s.label;
  return acc;
}, {});

export const formatINR = (val) => {
  const num = Number(val || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
};
