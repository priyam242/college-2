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

export const PRODUCTION_STAGES = [
  { key: 'ORDER_CREATED', label: 'Order Created', short: 'Created', pct: 5 },
  { key: 'ORDER_CONFIRMED', label: 'Order Confirmed', short: 'Confirmed', pct: 10 },
  { key: 'PRE_PRODUCTION_PLANNING', label: 'Pre-Prod Planning', short: 'Planning', pct: 18 },
  { key: 'CAD_CAM_PROGRAMMING', label: 'CAD/CAM Programming', short: 'CAD/CAM', pct: 30 },
  { key: 'PATTERN_FABRICATION_MACHINING', label: 'Pattern Fabrication / CNC', short: 'Machining', pct: 52 },
  { key: 'SURFACE_FINISHING_COATING', label: 'Surface Finishing & Coat', short: 'Finishing', pct: 68 },
  { key: 'QUALITY_INSPECTION_CMM', label: 'CMM Quality Inspection', short: 'CMM QC', pct: 78 },
  { key: 'READY_FOR_DISPATCH', label: 'Ready for Dispatch', short: 'Ready', pct: 85 },
  { key: 'SHIPPED_IN_TRANSIT', label: 'Shipped / In Transit', short: 'Shipped', pct: 92 },
  { key: 'DELIVERED_ACCEPTED', label: 'Delivered & Accepted', short: 'Delivered', pct: 97 },
  { key: 'ORDER_COMPLETED', label: 'Order Completed', short: 'Completed', pct: 100 },
];

export const formatINR = (val) => {
  const num = Number(val || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
};
