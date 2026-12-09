export const KPC_BRAND = {
  name: 'Khodel Pattern Craft',
  initials: 'KPC',
  tagline: 'Manufacturer of Wooden & Metallic Patterns',
  address: 'L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415, Gujarat',
  phoneLandline: '079-22971570',
  phoneMobile: '+91 9979231737',
  email: 'info@khodelpattern.com',
  gstin: '24AAEFK7650C1ZM',
};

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
