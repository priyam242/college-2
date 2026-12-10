import React, { useEffect, useRef, useState } from 'react';
import {
  INDIAN_STATES,
  computeGstSplit,
  formatINR,
  isValidGSTIN,
  resolvePlaceOfSupplyClient,
} from '../constants';
import { apiBootstrapOnce, apiFetch, getTabAuth } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile, compressImageFiles } from '../utils/imageCompressor';
import {
  findFirstFieldError,
  sanitizeMobileDigits,
  validateBankAccountNo,
  validateEmailFormat,
  validateGSTINFormat,
  validateHSNCode,
  validateHttpUrl,
  validateIFSC,
  validateIndianPhone,
  validateMinLength,
  validateNumberRange,
  validatePasswordRule,
  validateUPIId,
} from '../utils/validators';
import InvoiceModal from './InvoiceModal';
import ChallanModal from './ChallanModal';
import CADPreviewModal from './CADPreviewModal';
import PasswordInput from './PasswordInput';
import FieldErrorBubble from './FieldErrorBubble';
import ChangePasswordCard from './ChangePasswordCard';
import AdminMediaHub from './AdminMediaHub';
import JobCardModal from './JobCardModal';
import Sidebar, { cleanUserDisplayName } from './Sidebar';
import SubTabBar from './SubTabBar';

const SETTING_DISPLAY_LABELS = {
  gst_rate_percent: 'Standard GST Slab (HSN 8480)',
  catalogue_price_mode: 'Public Catalogue Pricing Display',
  odhav_shift_hours: 'Odhav G.I.D.C. Workshop Operating Hours',
};

const ACTIVITY_ACTION_LABELS = {
  USER_LOGIN: 'Signed In',
  CUSTOMER_REGISTERED: 'New Customer Registered',
  EMPLOYEE_CREATED: 'Workshop Staff Added',
  USER_STATUS_UPDATED: 'Account Access Updated',
  USER_PASSWORD_RESET: 'Password Reset',
  USER_DELETED: 'User Removed',
  PROFILE_UPDATED: 'Profile Updated',
  ADMIN_PROFILE_UPDATED: 'Admin Profile Updated',
  SELF_PROFILE_UPDATED: 'Profile Updated',
  PASSWORD_CHANGED: 'Password Changed',
  COMPANY_SETTINGS_UPDATED: 'Company Settings Updated',
  COMPANY_MEDIA_UPDATED: 'Company Logo / Banner Updated',
  SYSTEM_SETTING_UPDATED: 'Store Setting Updated',
  WHATSAPP_CONFIG_UPDATED: 'WhatsApp Settings Updated',
  WHATSAPP_TEMPLATE_UPDATED: 'WhatsApp Message Saved',
  PRODUCT_CREATED: 'Pattern Added',
  PRODUCT_UPDATED: 'Pattern Updated',
  PRODUCT_DELETED: 'Pattern Removed',
  PRODUCT_IMAGES_UPLOADED: 'Product Photos Uploaded',
  PRODUCT_IMAGE_UPDATED: 'Product Photo Updated',
  PRODUCT_IMAGE_DELETED: 'Product Photo Removed',
  MEDIA_ASSET_CREATED: 'Media Added',
  MEDIA_ASSET_UPDATED: 'Media Updated',
  MEDIA_ASSET_DELETED: 'Media Removed',
  RFQ_SUBMITTED: 'Inquiry Submitted',
  AI_ESTIMATE_RUN: 'Cost Estimate Calculated',
  RFQ_CANCELLED: 'Inquiry Cancelled',
  RFQ_REPEATED: 'Repeat Inquiry Submitted',
  QUOTATION_SENT: 'Quotation Sent',
  QUOTATION_REVISED: 'Quotation Revised',
  ORDER_CONFIRMED: 'Order Confirmed',
  ADMIN_DIRECT_ORDER_CREATED: 'Direct Order Created',
  JOB_ASSIGNED: 'Job Assigned',
  JOB_REOPENED: 'Job Reopened',
  WORK_STARTED: 'Work Started',
  WORK_COMPLETED: 'Pattern Completed',
  PRODUCTION_PROGRESS_UPDATED: 'Production Progress Updated',
  PRODUCTION_ISSUE_REPORTED: 'Shop Issue Reported',
  PRODUCTION_ISSUE_RESOLVED: 'Shop Issue Resolved',
  ORDER_DISPATCHED: 'Order Dispatched',
  ORDER_CANCELLED: 'Order Cancelled',
  DELIVERY_CONFIRMED: 'Delivery Confirmed',
  PAYMENT_RECORDED: 'Payment Recorded',
  SUPPORT_REPLY: 'Support Reply Sent',
  STOCK_ADJUSTED: 'Material Stock Adjusted',
  PO_GOODS_RECEIVED: 'Supplier Goods Received',
  AUTO_PO_CREATED: 'Purchase Order Created',
};

const ROLE_DISPLAY_LABELS = {
  ADMIN: 'Owner',
  EMPLOYEE: 'Workshop Staff',
  CUSTOMER: 'Customer',
};

function formatActivityAction(action) {
  if (!action) return 'Activity';
  if (ACTIVITY_ACTION_LABELS[action]) return ACTIVITY_ACTION_LABELS[action];
  return String(action)
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatActivityDetails(log) {
  let details = log?.details;
  if (typeof details === 'string') {
    try {
      details = JSON.parse(details);
    } catch {
      details = null;
    }
  }
  if (details && typeof details === 'object') {
    if (details.title) return details.title;
    if (details.name && details.sku) return `${details.name} (${details.sku})`;
    if (details.name) return details.name;
    if (details.quote_number) return `Quote ${details.quote_number}`;
    if (details.order_number) return `Order ${details.order_number}`;
    if (details.rfq_number) return `Inquiry ${details.rfq_number}`;
    if (details.job_code) return `Job ${details.job_code}`;
    if (details.challan_number) return `Challan ${details.challan_number}`;
    if (details.po_number) return `PO ${details.po_number}`;
    if (details.company_name) return details.company_name;
    if (details.email) return details.email;
  }
  const entityMap = {
    USER: 'Account record',
    PRODUCT: 'Catalogue pattern',
    SITE_MEDIA: 'Website media',
    COMPANY: 'Company profile',
    SYSTEM_SETTING: 'Catalogue preference',
    QUOTATION: 'Quotation record',
    ORDER: 'Workshop order',
    RFQ: 'Customer inquiry',
    PRODUCTION_JOB: 'Shop-floor job',
    RAW_MATERIAL: 'Raw material stock',
  };
  return entityMap[log?.entity_type] || 'Business record';
}

function formatActivityTimestamp(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const DEFAULT_WHATSAPP_TEMPLATE =
  'Namaste from *Khodel Pattern Craft* (Odhav G.I.D.C., Ahmedabad).\n' +
  'Thank you for connecting with us regarding your industrial foundry pattern requirement. Please review your latest quotation / order update on our portal: https://khodal-pattern.vercel.app\n' +
  'For quick assistance, feel free to reply here.';

const WA_EVENT_LABELS = {
  SYSTEM_TEST: 'Direct Message',
  DIRECT_MESSAGE: 'Direct Message',
  RFQ_SUBMITTED: 'Inquiry Received',
  QUOTATION_SENT: 'Quotation Sent',
  QUOTATION_REVISED: 'Quotation Revised',
  ORDER_CONFIRMED: 'Order Confirmed',
  WORK_STARTED: 'Fabrication Started',
  WORK_COMPLETED: 'Pattern Ready',
  ORDER_DISPATCHED: 'Dispatch & LR Update',
  SUPPORT_REPLY: 'Support Reply',
};

const WA_STATUS_META = {
  AUTO_SENT_API: {
    label: 'Auto-Sent',
    badgeClass: 'bg-success bg-opacity-10 text-success border border-success',
  },
  OPENED_IN_WHATSAPP: {
    label: 'Opened in WhatsApp',
    badgeClass: 'bg-success bg-opacity-10 text-success border border-success',
  },
  READY_1_CLICK_FREE: {
    label: 'Ready to Send',
    badgeClass: 'bg-light text-kpc-slate border border-secondary-subtle',
  },
  FAILED: {
    label: 'Send Failed',
    badgeClass: 'bg-danger bg-opacity-10 text-danger border border-danger',
  },
};

function formatSettingDisplay(setting) {
  if (setting.key === 'gst_rate_percent') {
    return `${setting.value}% (Intra-State Gujarat 9%+9% CGST/SGST | Inter-State 18% IGST)`;
  }
  if (setting.key === 'catalogue_price_mode') {
    return setting.value === 'INDICATIVE_REF'
      ? 'Show Indicative Starting Reference Prices'
      : 'Custom B2B Quotation Only (Hide Reference Prices)';
  }
  return setting.value;
}

function inferMaterialProfile(materialName) {
  const m = String(materialName || '').toLowerCase();
  if (m.includes('alum')) {
    return { mode: 'METAL', unit: 'Kg', density: 2.7, defaultRate: 620, defaultShrink: 1.3 };
  }
  if (m.includes('cast iron') || m.includes('sg iron') || m.includes('steel')) {
    return { mode: 'METAL', unit: 'Kg', density: 7.2, defaultRate: 340, defaultShrink: 1.0 };
  }
  if (m.includes('pine')) {
    return { mode: 'WOOD', unit: 'CFT', density: 0.55, defaultRate: 1650, defaultShrink: 1.0 };
  }
  return { mode: 'WOOD', unit: 'CFT', density: 0.65, defaultRate: 4200, defaultShrink: 1.0 };
}

function parseShrinkPct(val) {
  const m = String(val || '1.0').match(/([0-9]+(?:\.[0-9]+)?)/);
  return m ? parseFloat(m[1]) : 1.0;
}

function formatAdminShortDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const STANDARD_MATERIAL_CHIPS = [
  'Seasoned Burma Teak Wood',
  'Pine / Hardwood',
  'Epoxy Coated Wood',
  'CNC Aluminium 6061-T6',
  'Cast Iron / SG Iron',
  'SS / Brass Tooling',
  'Epoxy / PU Resin',
];

function computeNextSkuForPrefix(prefix, seedStart, productsList = []) {
  let maxNum = seedStart - 1;
  (productsList || []).forEach((p) => {
    const sku = String(p?.sku || '').trim().toUpperCase();
    if (sku.startsWith(prefix)) {
      const m = sku.slice(prefix.length).match(/^(\d+)/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!Number.isNaN(n) && n > maxNum) maxNum = n;
      }
    }
  });
  return `${prefix}${maxNum + 1}`;
}

function getCategoryPreset(categoryObj, existingProducts = []) {
  const cname = String(categoryObj?.name || '').toLowerCase();
  if (cname.includes('wood') || cname.includes('teak') || cname.includes('pine')) {
    return {
      sku: computeNextSkuForPrefix('KPC-WD-', 101, existingProducts),
      pattern_type: '2-Piece Split Wooden Pattern',
      material: 'Seasoned Burma Teak Wood',
      supported_list: ['Seasoned Burma Teak Wood', 'Pine / Hardwood', 'Epoxy Coated Wood'],
      tolerance_grade: 'IS 1513 Grade-A (±0.25 mm)',
      surface_finish: 'Shellac / Epoxy Sealed',
      application: 'Pump Casings, Valve Bodies & General Castings',
    };
  }
  if (cname.includes('metal') || cname.includes('cnc') || cname.includes('alum')) {
    return {
      sku: computeNextSkuForPrefix('KPC-AL-', 201, existingProducts),
      pattern_type: 'CNC Machined Metallic Pattern',
      material: 'CNC Aluminium 6061-T6',
      supported_list: ['CNC Aluminium 6061-T6', 'Cast Iron / SG Iron', 'SS / Brass Tooling'],
      tolerance_grade: 'ISO 2768-f (±0.05 mm CNC)',
      surface_finish: 'Hard Anodized / Mirror Buffed',
      application: 'High-Volume Automotive & Hydraulic Castings',
    };
  }
  if (cname.includes('core') || cname.includes('match') || cname.includes('plate')) {
    return {
      sku: computeNextSkuForPrefix('KPC-CB-', 301, existingProducts),
      pattern_type: 'Split Core Box / Match Plate',
      material: 'SG Iron / Hardened Aluminium',
      supported_list: ['SG Iron / Hardened Aluminium', 'CNC Aluminium 6061-T6', 'Cast Iron / SG Iron'],
      tolerance_grade: '±0.05 mm CNC',
      surface_finish: 'Precision Ground & Vent-Plugged',
      application: 'Shell Moulding, Hot-Box & Cold-Box Core Shooting',
    };
  }
  return {
    sku: computeNextSkuForPrefix('KPC-PT-', 401, existingProducts),
    pattern_type: '',
    material: '',
    supported_list: [],
    tolerance_grade: '',
    surface_finish: '',
    application: '',
  };
}

function parseDimsLWH(dimStr) {
  const m = String(dimStr || '').match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
  if (m) {
    return { dim_l: m[1], dim_w: m[2], dim_h: m[3] };
  }
  return { dim_l: '', dim_w: '', dim_h: '' };
}

function formatDimsLWH(l, w, h, fallbackStr = '') {
  const lv = String(l ?? '').trim();
  const wv = String(w ?? '').trim();
  const hv = String(h ?? '').trim();
  if (lv && wv && hv) return `${lv} x ${wv} x ${hv} mm`;
  if (lv || wv || hv) return [lv, wv, hv].filter(Boolean).join(' x ') + ' mm';
  return String(fallbackStr || '').trim() || 'Custom As Per Drawing';
}

function parseMaterialsList(csv) {
  return String(csv || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function AdminSimpleOrderTracker({ order }) {
  if (!order) return null;
  const job = order.jobs?.[0] || null;
  const jobSimple = job?.simple_status || (job?.status === 'COMPLETED' ? 'COMPLETED' : null);
  const isDelivered = ['DELIVERED_ACCEPTED', 'ORDER_COMPLETED'].includes(order.status);
  const isDispatched = order.status === 'SHIPPED_IN_TRANSIT';
  const isWorkDone = jobSimple === 'COMPLETED' || order.status === 'READY_FOR_DISPATCH';
  const isCancelled = order.status === 'CANCELLED';

  const activeStep = isCancelled
    ? 1
    : isDelivered || isDispatched
    ? 4
    : isWorkDone
    ? 3
    : job?.assigned_employee_id
    ? 2
    : 1;

  const steps = [
    { num: 1, label: '1. Order Confirmed' },
    { num: 2, label: '2. Pending with Craftsman' },
    { num: 3, label: '3. Work Completed (Ready)' },
    { num: 4, label: '4. Dispatched / Delivered' },
  ];

  const patternLabel = order.items?.[0]?.item_name || job?.title || order.order_number;

  return (
    <div className="p-3 border rounded bg-light">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div>
          <div className="fw-bold text-kpc-slate">{patternLabel}</div>
          <div className="small text-muted">
            {job?.assigned_employee_id
              ? `Craftsman: ${job.assigned_employee_name} • ${job.workstation || 'Workshop Floor'}`
              : 'Waiting for Craftsman Assignment'}
            {job?.job_code ? ` • ${job.job_code}` : ''}
          </div>
        </div>
        <div className="text-end">
          <div className="fw-bold font-mono text-kpc-slate small">{formatINR(order.total_amount_inr)}</div>
          <div className="font-mono text-muted" style={{ fontSize: '0.72rem' }}>
            Target: {order.expected_delivery_date || 'N/A'}
          </div>
        </div>
      </div>

      <div className="row g-2">
        {steps.map((st) => {
          const isDone = activeStep > st.num || (st.num === 4 && (isDelivered || isDispatched));
          const isCurrent = activeStep === st.num && !isDone && !isCancelled;
          return (
            <div key={st.num} className="col-6 col-md-3">
              <div
                className={`p-2 rounded border h-100 small d-flex align-items-center gap-2 ${
                  isDone
                    ? 'bg-success bg-opacity-10 border-success text-success fw-semibold'
                    : isCurrent
                    ? 'bg-warning bg-opacity-25 border-warning text-dark fw-bold'
                    : 'bg-white text-muted'
                }`}
              >
                <i
                  className={`bi ${
                    isDone
                      ? 'bi-check-circle-fill text-success'
                      : isCurrent
                      ? 'bi-hourglass-split text-dark'
                      : 'bi-circle text-muted'
                  }`}
                ></i>
                <span>{st.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AdminPortal({
  user,
  customLogoUrl = null,
  initialBootstrap = null,
  onConsumeBootstrap,
  refreshTrigger,
  requestedTab,
  onTabChange,
  onNotificationsSync,
  onCompanyUpdated,
  onCatalogueSynced,
  onUserUpdated,
  sidebarCollapsed = false,
  mobileSidebarOpen = false,
  onCloseMobileSidebar,
  onGoPublicHome,
  onLogout,
}) {
  const [tab, setTab] = useState(requestedTab?.tab || 'dashboard');
  const [rfqSubTab, setRfqSubTab] = useState('open_rfqs');
  const [prodSubTab, setProdSubTab] = useState('active');
  const [invSubTab, setInvSubTab] = useState('materials');
  const [billingSubTab, setBillingSubTab] = useState('invoices');
  const [auditSubTab, setAuditSubTab] = useState(requestedTab?.subTab || 'profile');
  const [auditFilter, setAuditFilter] = useState('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [materialFormOpen, setMaterialFormOpen] = useState(false);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [jobCardModalJob, setJobCardModalJob] = useState(null);
  const [calcOpen, setCalcOpen] = useState(true);
  const [calcParams, setCalcParams] = useState({
    length_mm: 500,
    width_mm: 360,
    height_mm: 240,
    qty: 1,
    material: 'Seasoned Burma Teak',
    allowancePct: 20,
    shrinkagePct: 1.0,
    materialRate: 4200,
    machiningHours: 14,
    hourlyRate: 1100,
    coreBoxCost: 6500,
    coatingQcCost: 3500,
  });

  const handleSelectTab = (nextTab) => {
    setTab(nextTab);
    onTabChange?.(nextTab);
  };
  const [kpis, setKpis] = useState(null);
  const [rfqs, setRfqs] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [orders, setOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [pos, setPos] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [sysInfo, setSysInfo] = useState({ settings: [], backups: [], database_backend: '' });
  const [companyInfo, setCompanyInfo] = useState(null);
  const [companyForm, setCompanyForm] = useState(null);
  const [savingCompany, setSavingCompany] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [mediaAssets, setMediaAssets] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [resetPwdModalUser, setResetPwdModalUser] = useState(null);
  const [resetPwdValue, setResetPwdValue] = useState('');
  const [adminProfileForm, setAdminProfileForm] = useState({
    full_name: user?.full_name || '',
    email: user?.email || '',
    phone: sanitizeMobileDigits(user?.phone || ''),
    current_password: '',
  });
  const [savingAdminProfile, setSavingAdminProfile] = useState(false);
  const [adminProfileFeedback, setAdminProfileFeedback] = useState({ text: '', type: 'info' });
  const [adminProfileErrors, setAdminProfileErrors] = useState({});
  const [empErrors, setEmpErrors] = useState({});
  const [resetPwdErrors, setResetPwdErrors] = useState({});
  const [waErrors, setWaErrors] = useState({});
  const [supplierErrors, setSupplierErrors] = useState({});
  const [dispatchErrors, setDispatchErrors] = useState({});
  const [directOrderErrors, setDirectOrderErrors] = useState({});
  const [companyErrors, setCompanyErrors] = useState({});
  const adminProfileFormRef = useRef(null);
  const empFormRef = useRef(null);
  const resetPwdFormRef = useRef(null);
  const waFormRef = useRef(null);
  const supplierFormRef = useRef(null);
  const dispatchFormRef = useRef(null);
  const directOrderFormRef = useRef(null);
  const companyFormRef = useRef(null);
  const [connError, setConnError] = useState(false);
  const hasLoadedRef = useRef(false);
  const lastBootstrapRef = useRef(null);
  const lastRefreshRef = useRef(refreshTrigger);

  const [newEmployee, setNewEmployee] = useState({
    full_name: '',
    email: '',
    phone: '',
    department: 'CNC Metallic Pattern Shop',
    password: '',
  });

  const [feedback, setFeedback] = useState('');
  const [quoteModalRfq, setQuoteModalRfq] = useState(null);
  const [reviseQuote, setReviseQuote] = useState(null);
  const [quoteItems, setQuoteItems] = useState([]);
  const [quoteLeadDays, setQuoteLeadDays] = useState(14);
  const [quoteRemarks, setQuoteRemarks] = useState('Includes CMM inspection report & epoxy pattern coating.');
  const [quotePosCode, setQuotePosCode] = useState('24');
  const [quotePosState, setQuotePosState] = useState('Gujarat');
  const [quoteBuyerGstin, setQuoteBuyerGstin] = useState('');

  const [assignModalOrder, setAssignModalOrder] = useState(null);
  const [assignForm, setAssignForm] = useState({
    assigned_employee_id: '',
    priority: 'HIGH',
    workstation: '5-Axis VMC Bay 1',
    instructions: '',
    deduct_material_id: '',
    deduct_qty: '',
  });

  const [editingMaterial, setEditingMaterial] = useState(null);
  const [materialForm, setMaterialForm] = useState({
    code: '',
    name: '',
    category: '',
    unit: '',
    unit_cost_inr: '',
    reorder_level: '',
    initial_quantity: '',
    warehouse_location: '',
    supplier_id: '',
  });
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    gstin: '',
    contact_person: '',
    phone: '',
    email: '',
    address: '',
    city: '',
  });

  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedQuotePrint, setSelectedQuotePrint] = useState(null);
  const [selectedChallanOrder, setSelectedChallanOrder] = useState(null);
  const [dispatchModalOrder, setDispatchModalOrder] = useState(null);
  const [dispatchForm, setDispatchForm] = useState({
    transporter_name: '',
    vehicle_number: '',
    lr_number: '',
    driver_phone: '',
    dispatch_date: '',
    receiver_name: '',
    dispatch_notes: '',
  });
  const [directOrderModalOpen, setDirectOrderModalOpen] = useState(false);
  const [savingDirectOrder, setSavingDirectOrder] = useState(false);
  const [resolveIssueModal, setResolveIssueModal] = useState(null);
  const [resolveIssueNotes, setResolveIssueNotes] = useState('Tooling recalibrated and verified by QA.');
  const [cancelOrderModalId, setCancelOrderModalId] = useState(null);
  const [cancelOrderReason, setCancelOrderReason] = useState('Cancelled by Proprietor');
  const [replyInquiryModal, setReplyInquiryModal] = useState(null);
  const [replyInquiryText, setReplyInquiryText] = useState('Our Odhav engineering desk will connect with you shortly.');
  const [replyInquiryStatus, setReplyInquiryStatus] = useState('RESPONDED');
  const [resolveComplaintModal, setResolveComplaintModal] = useState(null);
  const [resolveComplaintText, setResolveComplaintText] = useState('Issue verified and corrected by KPC Quality Assurance.');
  const [resolveComplaintStatus, setResolveComplaintStatus] = useState('RESOLVED');
  const [whatsappLogs, setWhatsappLogs] = useState([]);
  const [waSelectedCustomerId, setWaSelectedCustomerId] = useState('');
  const [waMobileInput, setWaMobileInput] = useState('');
  const [waComposerName, setWaComposerName] = useState('');
  const [waDefaultTemplate, setWaDefaultTemplate] = useState(DEFAULT_WHATSAPP_TEMPLATE);
  const [waMessageDraft, setWaMessageDraft] = useState(DEFAULT_WHATSAPP_TEMPLATE);
  const [waEditingMessage, setWaEditingMessage] = useState(false);
  const [savingWaTemplate, setSavingWaTemplate] = useState(false);
  const [sendingWaDirect, setSendingWaDirect] = useState(false);
  const [clearingWaTests, setClearingWaTests] = useState(false);
  const [waActionBanner, setWaActionBanner] = useState(null);
  const [directOrderForm, setDirectOrderForm] = useState({
    buyer_name: '',
    buyer_phone: '',
    buyer_email: '',
    company_name: '',
    buyer_gstin: '',
    place_of_supply_code: '24',
    place_of_supply_state: 'Gujarat',
    shipping_address: '',
    product_id: '',
    pattern_title: '',
    material: '',
    dimensions_mm: '',
    quantity: 1,
    taxable_amount_inr: '',
    advance_amount_inr: '',
    advance_mode: 'Cash / Direct',
    advance_utr_ref: '',
    expected_delivery_date: '',
    assigned_employee_id: '',
    workstation: '',
    priority: 'HIGH',
    instructions: '',
    notes: '',
  });
  const [previewDoc, setPreviewDoc] = useState(null);

  // Catalogue Management state (Unified Add/Edit + Photo Upload Modal & Category Drawer)
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productFormMode, setProductFormMode] = useState('ADD');
  const [editingProdId, setEditingProdId] = useState(null);
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [stagedPhotos, setStagedPhotos] = useState([]);
  const [customMaterialInput, setCustomMaterialInput] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newSubCat, setNewSubCat] = useState({ category_id: '', name: '' });

  const [productForm, setProductForm] = useState({
    category_id: '',
    sku: '',
    name: '',
    pattern_type: '',
    material: '',
    supported_list: [],
    dim_l: '',
    dim_w: '',
    dim_h: '',
    tolerance_grade: '',
    surface_finish: '',
    application: '',
    base_price_inr: '',
    lead_time_days: '14',
    status: 'ACTIVE',
    description: '',
  });

  const [newPO, setNewPO] = useState({
    supplier_id: '',
    raw_material_id: '',
    quantity: '',
    unit_price_inr: '',
    expected_date: '',
  });

  useEffect(() => {
    setAdminProfileForm({
      full_name: user?.full_name || '',
      email: user?.email || '',
      phone: sanitizeMobileDigits(user?.phone || ''),
      current_password: '',
    });
  }, [user?.id, user?.full_name, user?.email, user?.phone]);

  useEffect(() => {
    if (requestedTab?.tab) {
      const mapped =
        requestedTab.tab === 'orders'
          ? 'production'
          : requestedTab.tab === 'overview'
          ? 'dashboard'
          : requestedTab.tab;
      setTab(mapped);
      if (mapped === 'audit') {
        if (requestedTab.subTab) {
          setAuditSubTab(requestedTab.subTab);
        } else if (requestedTab.focusId === 'admin-personal-profile') {
          setAuditSubTab('profile');
        }
      }
      if (requestedTab.focusId) {
        setTimeout(() => {
          const target = document.getElementById(requestedTab.focusId);
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 90);
      }
    }
  }, [requestedTab]);

  const applyBootstrap = (boot) => {
    hasLoadedRef.current = true;
    setConnError(false);

    const empD = Array.isArray(boot?.employees) ? boot.employees : [];
    const catD = Array.isArray(boot?.categories) ? boot.categories : [];
    const matD = Array.isArray(boot?.materials) ? boot.materials : [];
    const supD = Array.isArray(boot?.suppliers) ? boot.suppliers : [];

    setKpis(boot?.kpis || null);
    setRfqs(Array.isArray(boot?.rfqs) ? boot.rfqs : []);
    setQuotes(Array.isArray(boot?.quotations) ? boot.quotations : []);
    setOrders(Array.isArray(boot?.orders) ? boot.orders : []);
    setEmployees(empD);
    setUsersList(Array.isArray(boot?.users) ? boot.users : []);
    setProducts(Array.isArray(boot?.products) ? boot.products : []);
    setCategories(catD);
    setMaterials(matD);
    setSuppliers(supD);
    setPos(Array.isArray(boot?.purchase_orders) ? boot.purchase_orders : []);
    setInvoices(Array.isArray(boot?.invoices) ? boot.invoices : []);
    setPayments(Array.isArray(boot?.payments) ? boot.payments : []);
    setInquiries(Array.isArray(boot?.inquiries) ? boot.inquiries : []);
    setComplaints(Array.isArray(boot?.complaints) ? boot.complaints : []);
    setAuditLogs(Array.isArray(boot?.audit_logs) ? boot.audit_logs : []);
    setSysInfo(boot?.settings || { settings: [], backups: [], database_backend: boot?.database_backend || '' });
    setCompanyInfo(boot?.company || null);
    if (boot?.company) {
      onCompanyUpdated?.(boot.company);
      setCompanyForm({
        name: boot.company.name || '',
        initials: boot.company.initials || 'KPC',
        tagline: boot.company.tagline || '',
        address: boot.company.address || '',
        phone_landline: boot.company.phone_landline || '',
        phone_mobile: sanitizeMobileDigits(boot.company.phone_mobile || ''),
        email: boot.company.email || '',
        whatsapp_number: boot.company.whatsapp_number || '',
        maps_url: boot.company.maps_url || '',
        hero_badge: boot.company.hero_badge || '',
        hero_title: boot.company.hero_title || '',
        hero_subtitle: boot.company.hero_subtitle || '',
        gstin: boot.company.gstin || '',
        state_code: boot.company.state_code || '24',
        hsn_code: boot.company.hsn_code || '8480',
        gst_rate_percent: boot.company.gst_rate_percent ?? 18,
        bank_name: boot.company.bank_name || '',
        bank_branch: boot.company.bank_branch || '',
        bank_account_holder: boot.company.bank_account_holder || '',
        account_number: boot.company.account_number || '',
        ifsc_code: boot.company.ifsc_code || '',
        bank_upi_id: boot.company.bank_upi_id || '',
        default_payment_terms: boot.company.default_payment_terms || '',
        default_quote_validity_days: boot.company.default_quote_validity_days ?? 15,
        catalogue_price_mode: boot.company.catalogue_price_mode || 'CUSTOM_QUOTE',
      });
    }
    setMediaAssets(Array.isArray(boot?.media_assets) ? boot.media_assets : []);
    onCatalogueSynced?.({
      company: boot?.company || null,
      products: Array.isArray(boot?.products) ? boot.products : [],
      categories: catD,
      media_assets: Array.isArray(boot?.media_assets) ? boot.media_assets : [],
    });
    if (boot?.whatsapp_template?.message_text) {
      setWaDefaultTemplate(boot.whatsapp_template.message_text);
      if (!waEditingMessage) {
        setWaMessageDraft(boot.whatsapp_template.message_text);
      }
    }
    if (Array.isArray(boot?.whatsapp_logs)) {
      setWhatsappLogs(boot.whatsapp_logs);
    }
    if (Array.isArray(boot?.notifications)) {
      onNotificationsSync?.(boot.notifications);
    }

    if (empD.length > 0 && !assignForm.assigned_employee_id) {
      setAssignForm((a) => ({ ...a, assigned_employee_id: empD[0].id }));
    }
    if (catD.length > 0 && !newSubCat.category_id) {
      setNewSubCat((s) => ({ ...s, category_id: catD[0].id }));
    }
    if (supD.length > 0 && !newPO.supplier_id) {
      setNewPO((p) => ({ ...p, supplier_id: supD[0].id }));
    }
    if (matD.length > 0 && !newPO.raw_material_id) {
      setNewPO((p) => ({ ...p, raw_material_id: matD[0].id }));
    }
  };

  const loadAll = async (force = false) => {
    const fetchBootstrap = () => apiBootstrapOnce('/api/bootstrap/admin', force);
    try {
      let boot;
      try {
        boot = await fetchBootstrap();
      } catch {
        await new Promise((r) => setTimeout(r, 350));
        boot = await fetchBootstrap();
      }
      applyBootstrap(boot);
    } catch {
      if (!hasLoadedRef.current) {
        setConnError(true);
      }
    }
  };

  useEffect(() => {
    const refreshChanged = lastRefreshRef.current !== refreshTrigger;
    lastRefreshRef.current = refreshTrigger;
    if (!refreshChanged && initialBootstrap) {
      if (lastBootstrapRef.current !== initialBootstrap) {
        lastBootstrapRef.current = initialBootstrap;
        applyBootstrap(initialBootstrap);
      }
      return;
    }
    loadAll();
  }, [refreshTrigger]);

  const openQuoteModal = (rfq) => {
    setReviseQuote(null);
    setQuoteModalRfq(rfq);
    setQuoteLeadDays(14);
    const prof = inferMaterialProfile(rfq.material_preference);
    const shrinkPct = parseShrinkPct(rfq.shrinkage_allowance) || prof.defaultShrink;
    setCalcOpen(true);
    setCalcParams({
      length_mm: Number(rfq.length_mm || 450),
      width_mm: Number(rfq.width_mm || 320),
      height_mm: Number(rfq.height_mm || 220),
      qty: Number(rfq.quantity || 1),
      material: rfq.material_preference || 'Seasoned Burma Teak',
      allowancePct: prof.mode === 'WOOD' ? 20 : 12,
      shrinkagePct: shrinkPct,
      materialRate: prof.defaultRate,
      machiningHours: 14,
      hourlyRate: 1100,
      coreBoxCost: rfq.core_box_required ? 6500 : 0,
      coatingQcCost: 3500,
    });
    const custUser = usersList.find((u) => u.id === rfq.customer_id);
    const bp = custUser?.business_profile;
    const pos = resolvePlaceOfSupplyClient(
      bp?.gstin || custUser?.gstin || rfq.customer_gstin,
      bp?.place_of_supply_code || custUser?.place_of_supply_code || rfq.place_of_supply_code || '24',
      bp?.place_of_supply_state || bp?.state || custUser?.place_of_supply_state || custUser?.state || rfq.place_of_supply_state || 'Gujarat'
    );
    setQuoteBuyerGstin(bp?.gstin || custUser?.gstin || rfq.customer_gstin || '');
    setQuotePosCode(pos.code);
    setQuotePosState(pos.name);
    setQuoteItems([
      {
        description: `${rfq.title} (${rfq.material_preference}, ${rfq.pattern_type})`,
        hsn_code: '8480',
        quantity: rfq.quantity || 1,
        unit: 'Set',
        unit_price_inr: 45000,
      },
    ]);
  };

  const openReviseQuoteModal = (quote) => {
    setQuoteModalRfq(null);
    setReviseQuote(quote);
    setQuoteLeadDays(quote.lead_time_days);
    setQuoteRemarks(quote.remarks || 'Revised pricing aligned with customer negotiation target.');
    const linkedRfq = rfqs.find((r) => r.id === quote.rfq_id);
    const prof = inferMaterialProfile(linkedRfq?.material_preference);
    setCalcOpen(false);
    setCalcParams({
      length_mm: Number(linkedRfq?.length_mm || 450),
      width_mm: Number(linkedRfq?.width_mm || 320),
      height_mm: Number(linkedRfq?.height_mm || 220),
      qty: Number(linkedRfq?.quantity || 1),
      material: linkedRfq?.material_preference || 'Seasoned Burma Teak',
      allowancePct: prof.mode === 'WOOD' ? 20 : 12,
      shrinkagePct: parseShrinkPct(linkedRfq?.shrinkage_allowance) || prof.defaultShrink,
      materialRate: prof.defaultRate,
      machiningHours: 14,
      hourlyRate: 1100,
      coreBoxCost: linkedRfq?.core_box_required ? 6500 : 0,
      coatingQcCost: 3500,
    });
    const pos = resolvePlaceOfSupplyClient(
      quote.buyer_gstin || quote.customer_gstin,
      quote.place_of_supply_code || '24',
      quote.place_of_supply_state || 'Gujarat'
    );
    setQuoteBuyerGstin(quote.buyer_gstin || quote.customer_gstin || '');
    setQuotePosCode(pos.code);
    setQuotePosState(pos.name);
    setQuoteItems(
      quote.items.map((it) => ({
        description: it.description,
        hsn_code: it.hsn_code || '8480',
        quantity: it.quantity,
        unit: it.unit || 'Set',
        unit_price_inr:
          quote.target_price_inr && quote.items.length === 1
            ? Math.round(quote.target_price_inr / it.quantity)
            : it.unit_price_inr,
      }))
    );
  };

  const handleSendOrReviseQuotation = async (e) => {
    e.preventDefault();
    const gstErr = validateGSTINFormat(quoteBuyerGstin, false);
    const leadErr = validateNumberRange(quoteLeadDays, 'Lead Time (Days)', { min: 1, max: 365 });
    if (gstErr || leadErr) {
      setFeedback(`Quotation Error: ${gstErr || leadErr}`);
      return;
    }
    if (!quoteItems.length) {
      setFeedback('Quotation Error: Add at least one quotation line item.');
      return;
    }
    for (let idx = 0; idx < quoteItems.length; idx += 1) {
      const it = quoteItems[idx];
      const itemErr =
        validateMinLength(it.description, 2, `Item #${idx + 1} Description`) ||
        validateHSNCode(it.hsn_code || '8480', true) ||
        validateNumberRange(it.quantity, `Item #${idx + 1} Quantity`, { min: 1, max: 5000 }) ||
        validateNumberRange(it.unit_price_inr, `Item #${idx + 1} Unit Rate (₹)`, { min: 1 });
      if (itemErr) {
        setFeedback(`Quotation Error: ${itemErr}`);
        return;
      }
    }
    try {
      const itemsPayload = quoteItems.map((it) => ({
        ...it,
        quantity: Number(it.quantity),
        unit_price_inr: Number(it.unit_price_inr),
      }));

      let res;
      if (reviseQuote) {
        res = await apiFetch(`/api/quotations/${reviseQuote.id}/revise`, {
          method: 'PUT',
          body: JSON.stringify({
            lead_time_days: Number(quoteLeadDays),
            validity_days: 15,
            remarks: quoteRemarks,
            place_of_supply_code: quotePosCode,
            place_of_supply_state: quotePosState,
            buyer_gstin: quoteBuyerGstin || null,
            items: itemsPayload,
          }),
        });
        setFeedback(`Revised Quotation ${res.quote_number} (Rev ${res.revision_number}) sent live to Customer!`);
      } else {
        res = await apiFetch('/api/quotations', {
          method: 'POST',
          body: JSON.stringify({
            rfq_id: quoteModalRfq.id,
            lead_time_days: Number(quoteLeadDays),
            validity_days: 15,
            remarks: quoteRemarks,
            place_of_supply_code: quotePosCode,
            place_of_supply_state: quotePosState,
            buyer_gstin: quoteBuyerGstin || null,
            items: itemsPayload,
          }),
        });
        setFeedback(`Quotation ${res.quote_number} sent live to Customer!`);
      }
      realtimeBus.publishLocal('QUOTATION_SENT', res);
      if (res?.whatsapp_dispatch) setWaActionBanner(res.whatsapp_dispatch);
      setQuoteModalRfq(null);
      setReviseQuote(null);
      await loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleAssignJob = async (e) => {
    e.preventDefault();
    if (!assignForm.assigned_employee_id) {
      setFeedback('Assign Job Error: Please select a workshop employee.');
      return;
    }
    const wsErr = validateMinLength(assignForm.workstation, 2, 'Workstation / Bay');
    if (wsErr) {
      setFeedback(`Assign Job Error: ${wsErr}`);
      return;
    }
    if (assignForm.deduct_material_id || String(assignForm.deduct_qty || '').trim()) {
      if (!assignForm.deduct_material_id) {
        setFeedback('Assign Job Error: Select a raw material to deduct.');
        return;
      }
      const dErr = validateNumberRange(assignForm.deduct_qty, 'Deduction Quantity', { min: 0.01 });
      if (dErr) {
        setFeedback(`Assign Job Error: ${dErr}`);
        return;
      }
    }
    try {
      const payload = {
        order_id: assignModalOrder.id,
        assigned_employee_id: Number(assignForm.assigned_employee_id),
        priority: assignForm.priority,
        workstation: assignForm.workstation,
        instructions: assignForm.instructions,
      };
      if (assignForm.deduct_material_id && Number(assignForm.deduct_qty) > 0) {
        payload.deduct_material_id = Number(assignForm.deduct_material_id);
        payload.deduct_qty = Number(assignForm.deduct_qty);
      }
      const res = await apiFetch('/api/orders/jobs/assign', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      realtimeBus.publishLocal('JOB_ASSIGNED', res);
      setAssignModalOrder(null);
      setAssignForm((f) => ({ ...f, deduct_material_id: '', deduct_qty: '' }));
      setFeedback(`Job ${res.job_code} assigned to ${res.assigned_employee} — Employee portal updated live!`);
      await loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleResolveIssue = (issue) => {
    const issueObj = typeof issue === 'object' ? issue : { id: issue, title: `Issue #${issue}` };
    setResolveIssueNotes(issueObj.resolution_notes || 'Tooling recalibrated and verified by QA.');
    setResolveIssueModal(issueObj);
  };

  const handleConfirmResolveIssue = async (e) => {
    e.preventDefault();
    if (!resolveIssueModal) return;
    const noteErr = validateMinLength(resolveIssueNotes, 3, 'Resolution notes');
    if (noteErr) {
      setFeedback(`Resolve Error: ${noteErr}`);
      return;
    }
    try {
      await apiFetch(`/api/orders/issues/${resolveIssueModal.id}/resolve`, {
        method: 'PUT',
        body: JSON.stringify({
          status: 'RESOLVED',
          resolution_notes: resolveIssueNotes.trim() || 'Tooling recalibrated and verified by QA.',
        }),
      });
      realtimeBus.publishLocal('PRODUCTION_ISSUE_RESOLVED', { issueId: resolveIssueModal.id });
      setFeedback(`Workshop issue "${resolveIssueModal.title}" marked RESOLVED.`);
      setResolveIssueModal(null);
      await loadAll(true);
    } catch (err) {
      setFeedback(`Resolve Error: ${err.message}`);
    }
  };

  const openDispatchModal = (ord) => {
    setDispatchModalOrder(ord);
    setDispatchForm({
      transporter_name: 'Shree Maruti Industrial Logistics',
      vehicle_number: 'GJ-01-XX-0000',
      lr_number: `LR-KPC-${Date.now().toString().slice(-5)}`,
      driver_phone: '',
      dispatch_date: new Date().toISOString().slice(0, 10),
      receiver_name: ord.customer_name || ord.customer_company || '',
      dispatch_notes: 'Pattern wooden crating sealed & CMM report enclosed.',
    });
  };

  const handleSubmitDispatch = async (e) => {
    e.preventDefault();
    if (!dispatchModalOrder) return;
    const firstErr = findFirstFieldError(
      [
        { field: 'transporter_name', error: validateMinLength(dispatchForm.transporter_name, 2, 'Transporter / Courier Name') },
        { field: 'driver_phone', error: validateIndianPhone(dispatchForm.driver_phone, false, 'Driver Mobile') },
      ],
      dispatchFormRef
    );
    if (firstErr) {
      setDispatchErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setDispatchErrors({});
    try {
      const res = await apiFetch('/api/orders/deliveries', {
        method: 'POST',
        body: JSON.stringify({
          order_id: dispatchModalOrder.id,
          transporter_name: dispatchForm.transporter_name,
          vehicle_number: dispatchForm.vehicle_number || null,
          lr_number: dispatchForm.lr_number || null,
          driver_phone: sanitizeMobileDigits(dispatchForm.driver_phone) || null,
          dispatch_date: dispatchForm.dispatch_date || null,
          receiver_name: dispatchForm.receiver_name || null,
          dispatch_notes: dispatchForm.dispatch_notes || null,
        }),
      });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', { orderId: dispatchModalOrder.id });
      if (res?.whatsapp_dispatch) setWaActionBanner(res.whatsapp_dispatch);
      setDispatchModalOrder(null);
      setFeedback(`Delivery Challan ${res.challan_number} created — Order shipped & Customer notified!`);
      await loadAll();
    } catch (err) {
      setFeedback(`Dispatch Error: ${err.message}`);
    }
  };

  const handleReopenJob = async (job) => {
    try {
      await apiFetch(`/api/orders/jobs/${job.id}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Reopened by Admin for QC / rework verification' }),
      });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', { jobId: job.id });
      setFeedback(`Job ${job.job_code} reopened to Pending for ${job.assigned_employee_name}.`);
      await loadAll();
    } catch (err) {
      setFeedback(`Reopen Error: ${err.message}`);
    }
  };

  const openDirectOrderModal = () => {
    const defaultDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    setDirectOrderForm({
      buyer_name: '',
      buyer_phone: '',
      buyer_email: '',
      company_name: '',
      buyer_gstin: '',
      place_of_supply_code: '24',
      place_of_supply_state: 'Gujarat',
      shipping_address: '',
      product_id: '',
      pattern_title: '',
      material: '',
      dimensions_mm: '',
      quantity: 1,
      taxable_amount_inr: '',
      advance_amount_inr: '',
      advance_mode: 'Cash / Direct',
      advance_utr_ref: '',
      expected_delivery_date: defaultDate,
      assigned_employee_id: employees[0]?.id ? String(employees[0].id) : '',
      workstation: '',
      priority: 'HIGH',
      instructions: '',
      notes: '',
    });
    setDirectOrderModalOpen(true);
  };

  const handleCreateDirectOrder = async (e) => {
    e.preventDefault();
    const estTotal = Number(directOrderForm.taxable_amount_inr || 0) * 1.18;
    const advErr = String(directOrderForm.advance_amount_inr || '').trim()
      ? validateNumberRange(directOrderForm.advance_amount_inr, 'Advance Paid (₹)', { min: 0, max: estTotal + 1 })
      : null;
    const firstErr = findFirstFieldError(
      [
        { field: 'buyer_name', error: validateMinLength(directOrderForm.buyer_name, 2, 'Buyer / Foundry Name') },
        { field: 'buyer_phone', error: validateIndianPhone(directOrderForm.buyer_phone, false, 'Buyer Mobile') },
        { field: 'buyer_gstin', error: validateGSTINFormat(directOrderForm.buyer_gstin, false) },
        { field: 'buyer_email', error: validateEmailFormat(directOrderForm.buyer_email, false, 'Buyer Email') },
        { field: 'pattern_title', error: validateMinLength(directOrderForm.pattern_title, 2, 'Pattern Title') },
        { field: 'material', error: validateMinLength(directOrderForm.material, 2, 'Material') },
        { field: 'quantity', error: validateNumberRange(directOrderForm.quantity, 'Quantity', { min: 1, max: 5000 }) },
        { field: 'taxable_amount_inr', error: validateNumberRange(directOrderForm.taxable_amount_inr, 'Agreed Taxable Amount (₹)', { min: 1 }) },
        { field: 'advance_amount_inr', error: advErr },
      ],
      directOrderFormRef
    );
    if (firstErr) {
      setDirectOrderErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setDirectOrderErrors({});
    setSavingDirectOrder(true);
    try {
      const payload = {
        buyer_name: directOrderForm.buyer_name.trim(),
        buyer_phone: sanitizeMobileDigits(directOrderForm.buyer_phone) || null,
        buyer_email: directOrderForm.buyer_email.trim() || null,
        company_name: directOrderForm.company_name.trim() || null,
        buyer_gstin: directOrderForm.buyer_gstin.trim() || null,
        place_of_supply_code: directOrderForm.place_of_supply_code,
        place_of_supply_state: directOrderForm.place_of_supply_state,
        shipping_address: directOrderForm.shipping_address.trim() || null,
        product_id: directOrderForm.product_id ? Number(directOrderForm.product_id) : null,
        pattern_title: directOrderForm.pattern_title.trim(),
        material: directOrderForm.material.trim() || 'Seasoned Burma Teak',
        dimensions_mm: directOrderForm.dimensions_mm.trim() || null,
        quantity: Number(directOrderForm.quantity || 1),
        taxable_amount_inr: Number(directOrderForm.taxable_amount_inr),
        advance_amount_inr: directOrderForm.advance_amount_inr ? Number(directOrderForm.advance_amount_inr) : null,
        advance_mode: directOrderForm.advance_mode || 'Cash / Direct',
        advance_utr_ref: directOrderForm.advance_utr_ref.trim() || null,
        expected_delivery_date: directOrderForm.expected_delivery_date || null,
        assigned_employee_id: directOrderForm.assigned_employee_id ? Number(directOrderForm.assigned_employee_id) : null,
        workstation: directOrderForm.workstation.trim() || 'Workshop Floor',
        priority: directOrderForm.priority || 'HIGH',
        instructions: directOrderForm.instructions.trim() || null,
        notes: directOrderForm.notes.trim() || null,
      };
      const created = await apiFetch('/api/orders/admin-direct', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      realtimeBus.publishLocal('ORDER_DIRECT_CREATED', created);
      if (created?.whatsapp_dispatch) setWaActionBanner(created.whatsapp_dispatch);
      setDirectOrderModalOpen(false);
      setFeedback(`Direct Factory Order ${created.order_number} & Job ${created.job_code} created cleanly!`);
      await loadAll(true);
    } catch (err) {
      setFeedback(`Direct Order Error: ${err.message}`);
    } finally {
      setSavingDirectOrder(false);
    }
  };

  // --- Catalogue & Media CRUD Handlers ---
  const handleCreateCategory = async (e) => {
    e.preventDefault();
    const err = validateMinLength(newCatName, 2, 'Category Name');
    if (err) {
      setFeedback(`Category Error: ${err}`);
      return;
    }
    try {
      await apiFetch('/api/catalogue/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim(), description: 'Industrial pattern category' }),
      });
      setNewCatName('');
      realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
      setFeedback('Category added.');
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!editingCat) return;
    const err = validateMinLength(editingCat.name, 2, 'Category Name');
    if (err) {
      setFeedback(`Category Error: ${err}`);
      return;
    }
    try {
      await apiFetch(`/api/catalogue/categories/${editingCat.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editingCat.name.trim(),
          description: editingCat.description || '',
          status: editingCat.status || 'ACTIVE',
        }),
      });
      setEditingCat(null);
      realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
      setFeedback('Category updated.');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Category Error: ${err.message}`);
    }
  };

  const handleSaveCompanySettings = async (e) => {
    e.preventDefault();
    if (!companyForm) return;
    const waDigits = String(companyForm.whatsapp_number || '').replace(/\D/g, '');
    const waErr =
      companyForm.whatsapp_number && companyForm.whatsapp_number.trim() && waDigits.length < 10
        ? 'WhatsApp Business Number must have at least 10 digits with country code (e.g. 919979231737).'
        : null;
    const derivedInitials =
      (companyForm.initials || '').trim() ||
      (companyForm.name || 'KPC')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 3)
        .map((w) => w[0].toUpperCase())
        .join('') ||
      'KPC';
    const firstErr = findFirstFieldError(
      [
        { field: 'name', error: validateMinLength(companyForm.name, 2, 'Company Name') },
        { field: 'tagline', error: validateMinLength(companyForm.tagline, 2, 'Brand Tagline') },
        { field: 'address', error: validateMinLength(companyForm.address, 4, 'Plant Address') },
        { field: 'phone_mobile', error: validateIndianPhone(companyForm.phone_mobile, false, 'Primary Mobile') },
        { field: 'email', error: validateEmailFormat(companyForm.email, true, 'Official Email') },
        { field: 'whatsapp_number', error: waErr },
        { field: 'maps_url', error: validateHttpUrl(companyForm.maps_url, false, 'Google Maps URL') },
        { field: 'gstin', error: validateGSTINFormat(companyForm.gstin, false) },
        { field: 'hsn_code', error: validateHSNCode(companyForm.hsn_code, false) },
        { field: 'gst_rate_percent', error: validateNumberRange(companyForm.gst_rate_percent ?? 18, 'GST Rate (%)', { min: 0, max: 28 }) },
        { field: 'default_quote_validity_days', error: validateNumberRange(companyForm.default_quote_validity_days ?? 15, 'Quote Validity (Days)', { min: 1, max: 180 }) },
        { field: 'account_number', error: validateBankAccountNo(companyForm.account_number, false) },
        { field: 'ifsc_code', error: validateIFSC(companyForm.ifsc_code, false) },
        { field: 'bank_upi_id', error: validateUPIId(companyForm.bank_upi_id, false) },
      ],
      companyFormRef
    );
    if (firstErr) {
      const gstBankFields = ['gstin', 'hsn_code', 'gst_rate_percent', 'default_quote_validity_days', 'account_number', 'ifsc_code', 'bank_upi_id'];
      const neededSubTab = gstBankFields.includes(firstErr.field) ? 'gst_bank' : 'company';
      if (auditSubTab !== neededSubTab) {
        setAuditSubTab(neededSubTab);
        setTimeout(() => {
          companyFormRef.current?.querySelector?.(`[data-field="${firstErr.field}"]`)?.focus();
        }, 40);
      }
      setCompanyErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setCompanyErrors({});
    setSavingCompany(true);
    try {
      const updated = await apiFetch('/api/admin/company', {
        method: 'PUT',
        body: JSON.stringify({
          ...companyForm,
          initials: derivedInitials,
          gst_rate_percent: Number(companyForm.gst_rate_percent ?? 18),
          default_quote_validity_days: Number(companyForm.default_quote_validity_days || 15),
        }),
      });
      setCompanyInfo(updated);
      onCompanyUpdated?.(updated);
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { company_updated: true });
      realtimeBus.publishLocal('COMPANY_UPDATED', updated);
      setFeedback('Company Profile, WhatsApp, Hero & Invoice Bank Settings updated live!');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Company Settings Error: ${err.message}`);
    } finally {
      setSavingCompany(false);
    }
  };

  const handleDeleteCategory = async (catId) => {
    try {
      await apiFetch(`/api/catalogue/categories/${catId}`, { method: 'DELETE' });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
      setFeedback('Category deleted.');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Category Error: ${err.message}`);
    }
  };

  const handleCreateSubCategory = async (e) => {
    e.preventDefault();
    if (!newSubCat.category_id) {
      setFeedback('Sub-Category Error: Select a parent category.');
      return;
    }
    const err = validateMinLength(newSubCat.name, 2, 'Sub-Category Name');
    if (err) {
      setFeedback(`Sub-Category Error: ${err}`);
      return;
    }
    try {
      await apiFetch('/api/catalogue/subcategories', {
        method: 'POST',
        body: JSON.stringify({ category_id: Number(newSubCat.category_id), name: newSubCat.name.trim() }),
      });
      setNewSubCat((s) => ({ ...s, name: '' }));
      realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
      setFeedback('Sub-category created.');
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleDeleteSubCategory = async (subId) => {
    try {
      await apiFetch(`/api/catalogue/subcategories/${subId}`, { method: 'DELETE' });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const clearStagedPhotos = (list) => {
    (list || []).forEach((item) => {
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
  };

  const openAddProductModal = () => {
    const firstCat = categories[0] || null;
    const preset = getCategoryPreset(firstCat, products);
    clearStagedPhotos(stagedPhotos);
    setStagedPhotos([]);
    setCustomMaterialInput('');
    setSkuManuallyEdited(false);
    setEditingProdId(null);
    setProductFormMode('ADD');
    setProductForm({
      category_id: firstCat ? String(firstCat.id) : '',
      sku: preset.sku,
      name: '',
      pattern_type: preset.pattern_type,
      material: preset.material,
      supported_list: preset.supported_list,
      dim_l: '',
      dim_w: '',
      dim_h: '',
      tolerance_grade: preset.tolerance_grade,
      surface_finish: preset.surface_finish,
      application: preset.application,
      base_price_inr: '',
      lead_time_days: '14',
      status: 'ACTIVE',
      description: '',
    });
    setProductModalOpen(true);
  };

  const openEditProductModal = (prod) => {
    const parsedDims = parseDimsLWH(prod.dimensions_mm);
    const supList = parseMaterialsList(prod.supported_materials || prod.material);
    clearStagedPhotos(stagedPhotos);
    setStagedPhotos([]);
    setCustomMaterialInput('');
    setSkuManuallyEdited(true);
    setEditingProdId(prod.id);
    setProductFormMode('EDIT');
    setProductForm({
      category_id: prod.category_id ? String(prod.category_id) : '',
      sku: prod.sku || '',
      name: prod.name || '',
      pattern_type: prod.pattern_type || '',
      material: prod.material || '',
      supported_list: supList,
      dim_l: parsedDims.dim_l,
      dim_w: parsedDims.dim_w,
      dim_h: parsedDims.dim_h,
      fallback_dims: prod.dimensions_mm || '',
      tolerance_grade: prod.tolerance_grade || '',
      surface_finish: prod.surface_finish || '',
      application: prod.application || '',
      base_price_inr: prod.base_price_inr != null ? String(prod.base_price_inr) : '',
      lead_time_days: prod.lead_time_days != null ? String(prod.lead_time_days) : '14',
      status: prod.status || 'ACTIVE',
      description: prod.description || '',
    });
    setProductModalOpen(true);
  };

  const closeProductModal = () => {
    clearStagedPhotos(stagedPhotos);
    setStagedPhotos([]);
    setProductModalOpen(false);
    setEditingProdId(null);
  };

  const handleProductCategoryChange = (catId) => {
    const cat = categories.find((c) => String(c.id) === String(catId));
    if (productFormMode === 'EDIT') {
      setProductForm((prev) => ({ ...prev, category_id: catId }));
      return;
    }
    const preset = getCategoryPreset(cat, products);
    setProductForm((prev) => ({
      ...prev,
      category_id: catId,
      sku: skuManuallyEdited ? prev.sku : preset.sku,
      pattern_type: preset.pattern_type,
      material: preset.material,
      supported_list: preset.supported_list,
      tolerance_grade: preset.tolerance_grade,
      surface_finish: preset.surface_finish,
      application: preset.application,
    }));
  };

  const handleStageProductFiles = async (fileList) => {
    if (!fileList || fileList.length === 0) return;
    try {
      const compressed = await compressImageFiles(fileList);
      setStagedPhotos((prev) => {
        const hasExistingPrimary = prev.some((x) => x.isPrimary);
        const added = compressed.map((file, idx) => ({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${idx}`,
          file,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          previewUrl: URL.createObjectURL(file),
          isPrimary: !hasExistingPrimary && prev.length === 0 && idx === 0,
        }));
        return [...prev, ...added];
      });
    } catch (err) {
      setFeedback(`Photo Selection Error: ${err.message}`);
    }
  };

  const handleRemoveStagedPhoto = (photoId) => {
    setStagedPhotos((prev) => {
      const target = prev.find((x) => x.id === photoId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((x) => x.id !== photoId);
      if (next.length > 0 && !next.some((x) => x.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next;
    });
  };

  const handleSetStagedPrimary = (photoId) => {
    setStagedPhotos((prev) => prev.map((x) => ({ ...x, isPrimary: x.id === photoId })));
  };

  const toggleSupportedMaterialChip = (chipLabel) => {
    setProductForm((prev) => {
      const exists = prev.supported_list.includes(chipLabel);
      const nextList = exists
        ? prev.supported_list.filter((m) => m !== chipLabel)
        : [...prev.supported_list, chipLabel];
      const nextPrimary = !prev.material
        ? chipLabel
        : prev.material;
      return { ...prev, supported_list: nextList, material: nextPrimary };
    });
  };

  const handleAddCustomMaterial = () => {
    const val = customMaterialInput.trim();
    if (!val) return;
    setProductForm((prev) => ({
      ...prev,
      supported_list: prev.supported_list.includes(val) ? prev.supported_list : [...prev.supported_list, val],
      material: prev.material || val,
    }));
    setCustomMaterialInput('');
  };

  const handleSaveProductForm = async (e) => {
    e.preventDefault();
    const prodErr =
      (!productForm.category_id ? 'Please select a Category.' : null) ||
      validateMinLength(productForm.sku, 2, 'SKU Code') ||
      validateMinLength(productForm.name, 2, 'Pattern Title') ||
      validateMinLength(productForm.material, 2, 'Primary Material') ||
      validateNumberRange(productForm.base_price_inr, 'Indicative Base Price (₹)', { min: 1 }) ||
      validateNumberRange(productForm.lead_time_days, 'Lead Time (Days)', { min: 1, max: 365 }) ||
      validateMinLength(productForm.description, 5, 'Technical Description') ||
      (String(productForm.dim_l || '').trim() ? validateNumberRange(productForm.dim_l, 'Length (mm)', { min: 1, max: 20000 }) : null) ||
      (String(productForm.dim_w || '').trim() ? validateNumberRange(productForm.dim_w, 'Width (mm)', { min: 1, max: 20000 }) : null) ||
      (String(productForm.dim_h || '').trim() ? validateNumberRange(productForm.dim_h, 'Height (mm)', { min: 1, max: 20000 }) : null);
    if (prodErr) {
      setFeedback(`Pattern Form Error: ${prodErr}`);
      return;
    }
    const formattedDims = formatDimsLWH(
      productForm.dim_l,
      productForm.dim_w,
      productForm.dim_h,
      productForm.fallback_dims
    );
    const supportedCsv =
      productForm.supported_list.length > 0
        ? productForm.supported_list.join(', ')
        : productForm.material.trim();
    setSavingProduct(true);
    try {
      if (productFormMode === 'ADD') {
        const fd = new FormData();
        fd.append('category_id', String(Number(productForm.category_id)));
        fd.append('sku', productForm.sku.trim());
        fd.append('name', productForm.name.trim());
        fd.append('pattern_type', productForm.pattern_type.trim() || 'Industrial Foundry Pattern');
        fd.append('material', productForm.material.trim());
        fd.append('supported_materials', supportedCsv);
        fd.append('dimensions_mm', formattedDims);
        fd.append('tolerance_grade', productForm.tolerance_grade.trim() || '±0.10 mm');
        fd.append('surface_finish', productForm.surface_finish.trim() || 'Foundry Protective Coat');
        fd.append('application', productForm.application.trim() || 'Industrial Casting');
        fd.append('base_price_inr', String(Number(productForm.base_price_inr || 1)));
        fd.append('lead_time_days', String(Number(productForm.lead_time_days || 14)));
        fd.append('description', productForm.description.trim());
        const primaryIdx = Math.max(0, stagedPhotos.findIndex((s) => s.isPrimary));
        fd.append('primary_index', String(primaryIdx));
        stagedPhotos.forEach((s) => fd.append('files', s.file));

        await apiFetch('/api/catalogue/products/with-photos', {
          method: 'POST',
          body: fd,
        });
        realtimeBus.publishLocal('CATALOGUE_UPDATED', {});
        setFeedback(
          `Pattern ${productForm.sku.trim()} published${stagedPhotos.length > 0 ? ` with ${stagedPhotos.length} real photo${stagedPhotos.length === 1 ? '' : 's'}` : ''}.`
        );
      } else if (editingProdId) {
        await apiFetch(`/api/catalogue/products/${editingProdId}`, {
          method: 'PUT',
          body: JSON.stringify({
            category_id: Number(productForm.category_id),
            name: productForm.name.trim(),
            pattern_type: productForm.pattern_type.trim(),
            material: productForm.material.trim(),
            supported_materials: supportedCsv,
            dimensions_mm: formattedDims,
            tolerance_grade: productForm.tolerance_grade.trim(),
            surface_finish: productForm.surface_finish.trim(),
            application: productForm.application.trim(),
            base_price_inr: Number(productForm.base_price_inr),
            lead_time_days: Number(productForm.lead_time_days),
            description: productForm.description.trim(),
            status: productForm.status,
          }),
        });
        if (stagedPhotos.length > 0) {
          const ordered = [...stagedPhotos].sort((a, b) => (a.isPrimary === b.isPrimary ? 0 : a.isPrimary ? -1 : 1));
          const fd = new FormData();
          fd.append('make_primary', stagedPhotos.some((s) => s.isPrimary) ? 'true' : 'false');
          ordered.forEach((s) => fd.append('files', s.file));
          await apiFetch(`/api/catalogue/products/${editingProdId}/images`, {
            method: 'POST',
            body: fd,
          });
        }
        realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: editingProdId });
        setFeedback(`Pattern ${productForm.sku} updated live.`);
      }
      closeProductModal();
      await loadAll(true);
    } catch (err) {
      setFeedback(`Pattern Save Error: ${err.message}`);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleProductVisibility = async (prodId) => {
    try {
      const updated = await apiFetch(`/api/catalogue/products/${prodId}/visibility`, { method: 'PATCH' });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: prodId });
      setFeedback(`Product ${updated.sku} is now ${updated.status}.`);
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleDeleteProduct = async (prod) => {
    if (!window.confirm(`Delete product ${prod.sku} (${prod.name})?`)) return;
    try {
      await apiFetch(`/api/catalogue/products/${prod.id}`, { method: 'DELETE' });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { deleted_product_id: prod.id });
      setFeedback(`Deleted product ${prod.sku}.`);
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleUploadProductPhotos = async (prodId, fileList, makePrimary = true) => {
    if (!fileList || fileList.length === 0) return;
    try {
      const compressed = await compressImageFiles(fileList);
      const fd = new FormData();
      fd.append('make_primary', makePrimary ? 'true' : 'false');
      compressed.forEach((f) => fd.append('files', f));
      await apiFetch(`/api/catalogue/products/${prodId}/images`, {
        method: 'POST',
        body: fd,
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: prodId });
      setFeedback(`Uploaded ${compressed.length} product ${compressed.length === 1 ? 'photo' : 'photos'}!`);
      await loadAll(true);
    } catch (err) {
      setFeedback(`Photo Upload Error: ${err.message}`);
    }
  };

  const handleSetPrimaryPhoto = async (prodId, imageId) => {
    try {
      await apiFetch(`/api/catalogue/products/${prodId}/images/${imageId}/primary`, {
        method: 'PATCH',
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: prodId });
      setFeedback('Updated primary product thumbnail.');
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleDeleteProductPhoto = async (prodId, imageId) => {
    try {
      await apiFetch(`/api/catalogue/products/${prodId}/images/${imageId}`, {
        method: 'DELETE',
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: prodId });
      setFeedback('Product photo deleted.');
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleUploadCompanyMedia = async (mediaType, file) => {
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      const fd = new FormData();
      fd.append('media_type', mediaType);
      fd.append('file', compressed);
      const updatedComp = await apiFetch('/api/auth/company/media', { method: 'POST', body: fd });
      if (updatedComp) {
        setCompanyInfo(updatedComp);
        onCompanyUpdated?.(updatedComp);
      }
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { company_media: mediaType });
      realtimeBus.publishLocal('COMPANY_UPDATED', { company_media: mediaType });
      setFeedback(`Company ${mediaType} updated and synced live.`);
      await loadAll(true);
    } catch (err) {
      setFeedback(`Media Error: ${err.message}`);
    }
  };

  const handleDeleteCompanyMedia = async (mediaType) => {
    try {
      const updatedComp = await apiFetch(`/api/auth/company/media/${mediaType}`, { method: 'DELETE' });
      if (updatedComp) {
        setCompanyInfo(updatedComp);
        onCompanyUpdated?.(updatedComp);
      }
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { company_media: mediaType, removed: true });
      realtimeBus.publishLocal('COMPANY_UPDATED', { company_media: mediaType, removed: true });
      setFeedback(`Company custom ${mediaType} removed (reverted to default KPC emblem).`);
      await loadAll(true);
    } catch (err) {
      setFeedback(err.message);
    }
  };

  // --- Inventory & PO Handlers ---
  const handleAdjustStock = async (matId, delta) => {
    await apiFetch(`/api/inventory/materials/${matId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ quantity_delta: delta }),
    });
    realtimeBus.publishLocal('INVENTORY_UPDATED', { matId });
    await loadAll();
  };

  const handleAutoCreatePO = async (matId) => {
    try {
      const res = await apiFetch(`/api/inventory/materials/${matId}/auto-po`, { method: 'POST' });
      realtimeBus.publishLocal('INVENTORY_UPDATED', { po_number: res.po_number });
      setFeedback(
        `Smart Procurement: Auto-created ${res.po_number} for ${res.ordered_qty} units of ${res.material_name} (${formatINR(res.total_amount_inr)}).`
      );
      await loadAll();
    } catch (err) {
      setFeedback(`Auto-PO Error: ${err.message}`);
    }
  };

  const handleCreatePO = async (e) => {
    e.preventDefault();
    const err =
      (!newPO.supplier_id ? 'Select a supplier.' : null) ||
      (!newPO.raw_material_id ? 'Select a raw material.' : null) ||
      validateNumberRange(newPO.quantity, 'PO Quantity', { min: 0.01 }) ||
      validateNumberRange(newPO.unit_price_inr, 'PO Unit Rate (₹)', { min: 0.01 });
    if (err) {
      setFeedback(`PO Error: ${err}`);
      return;
    }
    try {
      const res = await apiFetch('/api/inventory/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: Number(newPO.supplier_id),
          expected_date: newPO.expected_date || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          items: [
            {
              raw_material_id: Number(newPO.raw_material_id),
              quantity: Number(newPO.quantity),
              unit_price_inr: Number(newPO.unit_price_inr),
            },
          ],
        }),
      });
      setNewPO((p) => ({ ...p, quantity: '', unit_price_inr: '', expected_date: '' }));
      setFeedback(`Purchase Order ${res.po_number} issued.`);
      await loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleReceivePO = async (poId) => {
    await apiFetch(`/api/inventory/purchase-orders/${poId}/receive`, { method: 'POST' });
    realtimeBus.publishLocal('INVENTORY_UPDATED', { poId });
    setFeedback('PO goods received into Odhav stock & Supplier Invoice logged.');
    await loadAll();
  };

  const resetMaterialForm = () => {
    setEditingMaterial(null);
    setMaterialFormOpen(false);
    setMaterialForm({
      code: '',
      name: '',
      category: '',
      unit: '',
      unit_cost_inr: '',
      reorder_level: '',
      initial_quantity: '',
      warehouse_location: '',
      supplier_id: '',
    });
  };

  const handleSaveMaterial = async (e) => {
    e.preventDefault();
    const err =
      validateMinLength(materialForm.code, 2, 'Material Code') ||
      validateMinLength(materialForm.name, 2, 'Material Name') ||
      validateMinLength(materialForm.category, 2, 'Category') ||
      validateMinLength(materialForm.unit, 1, 'Unit') ||
      validateNumberRange(materialForm.unit_cost_inr, 'Rate (₹)', { min: 0.01 }) ||
      (String(materialForm.reorder_level || '').trim() !== ''
        ? validateNumberRange(materialForm.reorder_level, 'Reorder Level', { min: 0 })
        : null) ||
      (String(materialForm.initial_quantity || '').trim() !== ''
        ? validateNumberRange(materialForm.initial_quantity, 'Quantity On Hand', { min: 0 })
        : null);
    if (err) {
      setFeedback(`Material Error: ${err}`);
      return;
    }
    try {
      const base = {
        code: materialForm.code.trim(),
        name: materialForm.name.trim(),
        category: materialForm.category.trim(),
        unit: materialForm.unit.trim(),
        unit_cost_inr: Number(materialForm.unit_cost_inr),
        reorder_level: Number(materialForm.reorder_level || 0),
        warehouse_location: materialForm.warehouse_location.trim() || 'Odhav Unit-1',
        supplier_id: materialForm.supplier_id ? Number(materialForm.supplier_id) : null,
      };
      if (editingMaterial) {
        await apiFetch(`/api/inventory/materials/${editingMaterial.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            ...base,
            quantity_on_hand:
              materialForm.initial_quantity !== '' ? Number(materialForm.initial_quantity) : undefined,
          }),
        });
        setFeedback(`Raw material ${base.name} updated.`);
      } else {
        await apiFetch('/api/inventory/materials', {
          method: 'POST',
          body: JSON.stringify({
            ...base,
            initial_quantity: Number(materialForm.initial_quantity || 0),
          }),
        });
        setFeedback(`Raw material ${base.name} added to Odhav store.`);
      }
      resetMaterialForm();
      realtimeBus.publishLocal('INVENTORY_UPDATED', {});
      await loadAll(true);
    } catch (err) {
      setFeedback(`Material Error: ${err.message}`);
    }
  };

  const handleDeleteMaterial = async (matId) => {
    if (!window.confirm('Delete this raw material record from store?')) return;
    try {
      await apiFetch(`/api/inventory/materials/${matId}`, { method: 'DELETE' });
      setFeedback('Raw material removed.');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Material Error: ${err.message}`);
    }
  };

  const resetSupplierForm = () => {
    setEditingSupplier(null);
    setSupplierFormOpen(false);
    setSupplierForm({
      name: '',
      gstin: '',
      contact_person: '',
      phone: '',
      email: '',
      address: '',
      city: '',
    });
  };

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'name', error: validateMinLength(supplierForm.name, 2, 'Supplier Name') },
        { field: 'phone', error: validateIndianPhone(supplierForm.phone, true, 'Supplier Phone') },
        { field: 'gstin', error: validateGSTINFormat(supplierForm.gstin, false) },
        { field: 'city', error: validateMinLength(supplierForm.city, 2, 'City') },
        { field: 'email', error: validateEmailFormat(supplierForm.email, false, 'Supplier Email') },
      ],
      supplierFormRef
    );
    if (firstErr) {
      setSupplierErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setSupplierErrors({});
    const cleanSupplier = {
      ...supplierForm,
      phone: sanitizeMobileDigits(supplierForm.phone),
    };
    try {
      if (editingSupplier) {
        await apiFetch(`/api/inventory/suppliers/${editingSupplier.id}`, {
          method: 'PUT',
          body: JSON.stringify(cleanSupplier),
        });
        setFeedback(`Supplier ${supplierForm.name} updated.`);
      } else {
        await apiFetch('/api/inventory/suppliers', {
          method: 'POST',
          body: JSON.stringify(cleanSupplier),
        });
        setFeedback(`Supplier ${supplierForm.name} added.`);
      }
      resetSupplierForm();
      await loadAll();
    } catch (err) {
      setFeedback(`Supplier Error: ${err.message}`);
    }
  };

  const handleDeleteSupplier = async (supId) => {
    if (!window.confirm('Delete this supplier from directory?')) return;
    try {
      await apiFetch(`/api/inventory/suppliers/${supId}`, { method: 'DELETE' });
      setFeedback('Supplier removed.');
      await loadAll();
    } catch (err) {
      setFeedback(`Supplier Error: ${err.message}`);
    }
  };

  const handleAdminCancelOrder = (ordId) => {
    setCancelOrderReason('Cancelled by Proprietor');
    setCancelOrderModalId(ordId);
  };

  const handleConfirmAdminCancelOrder = async (e) => {
    e.preventDefault();
    if (!cancelOrderModalId) return;
    const reasonErr = validateMinLength(cancelOrderReason, 3, 'Cancellation reason');
    if (reasonErr) {
      setFeedback(`Cancel Error: ${reasonErr}`);
      return;
    }
    try {
      const res = await apiFetch(`/api/orders/${cancelOrderModalId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelOrderReason.trim() || 'Cancelled by Proprietor' }),
      });
      realtimeBus.publishLocal('ORDER_CANCELLED', res);
      setCancelOrderModalId(null);
      setFeedback(`Order ${res.order_number} cancelled.`);
      await loadAll(true);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleDownloadCad = async (doc) => {
    const { token } = getTabAuth();
    const res = await fetch(`/api/rfqs/documents/${doc.id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.file_name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReplyInquiry = (inq) => {
    const inqObj = typeof inq === 'object' ? inq : { id: inq, subject: `Inquiry #${inq}` };
    setReplyInquiryText(inqObj.admin_reply || 'Our Odhav team will review your requirements and connect shortly.');
    setReplyInquiryStatus(inqObj.status === 'RESOLVED' ? 'RESOLVED' : 'RESPONDED');
    setReplyInquiryModal(inqObj);
  };

  const handleConfirmReplyInquiry = async (e) => {
    e.preventDefault();
    if (!replyInquiryModal) return;
    const replyErr = validateMinLength(replyInquiryText, 2, 'Reply message');
    if (replyErr) {
      setFeedback(`Reply Error: ${replyErr}`);
      return;
    }
    try {
      const res = await apiFetch(`/api/billing/inquiries/${replyInquiryModal.id}/reply`, {
        method: 'PUT',
        body: JSON.stringify({
          admin_reply: replyInquiryText.trim(),
          status: replyInquiryStatus,
        }),
      });
      if (res?.whatsapp_dispatch) setWaActionBanner(res.whatsapp_dispatch);
      realtimeBus.publishLocal('INQUIRY_UPDATED', res);
      setReplyInquiryModal(null);
      setFeedback('Support reply saved and WhatsApp message prepared for customer.');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Reply Error: ${err.message}`);
    }
  };

  const handleOpenResolveComplaint = (comp) => {
    setResolveComplaintText(comp.resolution || 'Verified by Quality Assurance team.');
    setResolveComplaintStatus('RESOLVED');
    setResolveComplaintModal(comp);
  };

  const handleConfirmResolveComplaint = async (e) => {
    e.preventDefault();
    if (!resolveComplaintModal) return;
    const resErr = validateMinLength(resolveComplaintText, 2, 'Resolution notes');
    if (resErr) {
      setFeedback(`Ticket Error: ${resErr}`);
      return;
    }
    try {
      const res = await apiFetch(`/api/billing/complaints/${resolveComplaintModal.id}/resolve`, {
        method: 'PUT',
        body: JSON.stringify({
          status: resolveComplaintStatus,
          resolution: resolveComplaintText.trim(),
        }),
      });
      if (res?.whatsapp_dispatch) setWaActionBanner(res.whatsapp_dispatch);
      realtimeBus.publishLocal('COMPLAINT_UPDATED', res);
      setResolveComplaintModal(null);
      setFeedback('QA ticket resolution saved and WhatsApp update prepared for customer.');
      await loadAll(true);
    } catch (err) {
      setFeedback(`Ticket Error: ${err.message}`);
    }
  };

  const handleSelectWaCustomer = (custId) => {
    setWaSelectedCustomerId(custId);
    if (!custId) {
      setWaComposerName('');
      return;
    }
    const cust = usersList.find((u) => String(u.id) === String(custId));
    if (cust) {
      const digits = String(cust.phone || '').replace(/\D/g, '');
      const local10 = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
      setWaMobileInput(local10);
      setWaComposerName(cust.full_name || '');
    }
  };

  const handleSaveWaDefaultTemplate = async () => {
    const trimmed = (waMessageDraft || '').trim();
    if (trimmed.length < 5) {
      setFeedback('WhatsApp Error: Message must be at least 5 characters.');
      return;
    }
    setSavingWaTemplate(true);
    try {
      const saved = await apiFetch('/api/admin/whatsapp/template', {
        method: 'PUT',
        body: JSON.stringify({ message_text: trimmed }),
      });
      const finalMsg = saved?.message_text || trimmed;
      setWaDefaultTemplate(finalMsg);
      setWaMessageDraft(finalMsg);
      setWaEditingMessage(false);
      setFeedback('Default WhatsApp message saved!');
    } catch (err) {
      setFeedback(`WhatsApp Save Error: ${err.message}`);
    } finally {
      setSavingWaTemplate(false);
    }
  };

  const handleResetWaDefaultTemplate = () => {
    setWaMessageDraft(DEFAULT_WHATSAPP_TEMPLATE);
    setFeedback('Restored standard KPC WhatsApp message wording.');
  };

  const handleSendDirectWhatsapp = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    const msgClean = (waMessageDraft || '').trim();
    const firstErr = findFirstFieldError(
      [
        { field: 'waMobileInput', error: validateIndianPhone(waMobileInput, true, 'Customer Mobile Number') },
        {
          field: 'waMessageDraft',
          error: msgClean.length < 5 ? 'Please enter at least 5 characters in the message box.' : null,
        },
      ],
      waFormRef
    );
    if (firstErr) {
      setWaErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setWaErrors({});
    const digits = sanitizeMobileDigits(waMobileInput);
    setSendingWaDirect(true);
    try {
      const res = await apiFetch('/api/admin/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({
          mobile_number: digits,
          message_text: msgClean,
          customer_id: waSelectedCustomerId ? Number(waSelectedCustomerId) : undefined,
          customer_name: waComposerName || undefined,
        }),
      });
      setWaActionBanner(res);
      setWhatsappLogs((prev) => [res, ...prev.filter((w) => w.id !== res.id)]);
      setWaEditingMessage(false);
      if (res.status !== 'AUTO_SENT_API' && res.wa_url) {
        try {
          window.open(res.wa_url, '_blank', 'noopener,noreferrer');
        } catch {
          // Popup blocker fallback handled via waActionBanner & history link
        }
      }
      setFeedback(
        res.status === 'AUTO_SENT_API'
          ? `Official WhatsApp message sent to +${res.customer_phone}!`
          : `WhatsApp message prepared for +${res.customer_phone}. Complete send in WhatsApp or use the green button below.`
      );
      await loadAll(true);
    } catch (err) {
      setFeedback(`WhatsApp Error: ${err.message}`);
    } finally {
      setSendingWaDirect(false);
    }
  };

  const handleOpenHistoryWhatsapp = async (logRow) => {
    if (!logRow || logRow.status !== 'READY_1_CLICK_FREE') return;
    setWhatsappLogs((prev) =>
      prev.map((w) => (w.id === logRow.id ? { ...w, status: 'OPENED_IN_WHATSAPP' } : w))
    );
    try {
      await apiFetch(`/api/admin/whatsapp/logs/${logRow.id}/opened`, { method: 'PATCH' });
    } catch {
      // Non-fatal UI status update
    }
  };

  const handleDeleteWhatsappRow = async (logId) => {
    try {
      await apiFetch(`/api/admin/whatsapp/logs/${logId}`, { method: 'DELETE' });
      setWhatsappLogs((prev) => prev.filter((w) => w.id !== logId));
      setFeedback('Removed entry from WhatsApp message history.');
    } catch (err) {
      setFeedback(`Delete Error: ${err.message}`);
    }
  };

  const handleClearTestWhatsappLogs = async () => {
    setClearingWaTests(true);
    try {
      const res = await apiFetch('/api/admin/whatsapp/logs/clear-tests', { method: 'DELETE' });
      setWhatsappLogs((prev) =>
        prev.filter((w) => w.event_type !== 'SYSTEM_TEST' && w.customer_name !== 'Test Recipient')
      );
      setFeedback(`Cleared ${res?.deleted_count ?? 0} old test log entries.`);
    } catch (err) {
      setFeedback(`Clear Test Logs Error: ${err.message}`);
    } finally {
      setClearingWaTests(false);
    }
  };

  const handleTriggerBackup = async () => {
    try {
      const res = await apiFetch('/api/admin/backup', { method: 'POST' });
      const blob = new Blob([JSON.stringify(res.snapshot_json || res, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.backup_name || `kpc-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback('Business backup downloaded and saved.');
      await loadAll();
    } catch (err) {
      setFeedback(`Backup Error: ${err.message}`);
    }
  };

  const handleDownloadBackup = async (backup) => {
    try {
      const { token } = getTabAuth();
      const res = await fetch(`/api/admin/backups/${backup.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Snapshot download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backup.backup_name || `kpc-backup-${backup.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback(`Backup Download Error: ${err.message}`);
    }
  };

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'full_name', error: validateMinLength(newEmployee.full_name, 2, 'Full Name') },
        { field: 'email', error: validateEmailFormat(newEmployee.email, true, 'Staff Email') },
        { field: 'phone', error: validateIndianPhone(newEmployee.phone, true, 'Staff Mobile') },
        { field: 'department', error: validateMinLength(newEmployee.department, 2, 'Department / Shop') },
        { field: 'password', error: validatePasswordRule(newEmployee.password, 6, 'Temporary Password', false) },
      ],
      empFormRef
    );
    if (firstErr) {
      setEmpErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setEmpErrors({});
    try {
      const res = await apiFetch('/api/admin/employees', {
        method: 'POST',
        body: JSON.stringify({
          ...newEmployee,
          phone: sanitizeMobileDigits(newEmployee.phone),
        }),
      });
      realtimeBus.publishLocal('USER_CREATED', res);
      setFeedback(`Employee ${res.full_name} (${res.department}) created and enabled.`);
      setNewEmployee({ full_name: '', email: '', phone: '', department: 'CNC Metallic Pattern Shop', password: '' });
      await loadAll();
    } catch (err) {
      setFeedback(`Error creating employee: ${err.message}`);
    }
  };

  const handleToggleUserStatus = async (u) => {
    const nextStatus = u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      realtimeBus.publishLocal('USER_STATUS_UPDATED', { id: u.id, status: nextStatus });
      setFeedback(`${u.full_name} marked ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`Permanently remove ${u.full_name} (${u.email})? This deletes their account and access permanently.`)) {
      return;
    }
    try {
      const res = await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      realtimeBus.publishLocal('USER_DELETED', { id: u.id });
      setFeedback(res.message || `Account ${u.email} removed permanently.`);
      await loadAll();
    } catch (err) {
      setFeedback(`Remove Account Error: ${err.message}`);
    }
  };

  const handleResetUserPassword = async (e) => {
    e.preventDefault();
    if (!resetPwdModalUser) return;
    const firstErr = findFirstFieldError(
      [{ field: 'resetPwdValue', error: validatePasswordRule(resetPwdValue, 6, 'New Password', false) }],
      resetPwdFormRef
    );
    if (firstErr) {
      setResetPwdErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setResetPwdErrors({});
    try {
      const res = await apiFetch(`/api/admin/users/${resetPwdModalUser.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ new_password: resetPwdValue }),
      });
      setResetPwdModalUser(null);
      setResetPwdValue('');
      setFeedback(res.message || 'User password updated.');
    } catch (err) {
      setFeedback(`Password Reset Error: ${err.message}`);
    }
  };

  const adminSidebarGroups = [
    {
      heading: 'OPERATIONS',
      items: [
        { key: 'dashboard', label: 'Overview & KPIs', icon: 'bi-speedometer2' },
        { key: 'rfqs', label: 'Customer RFQs & Quotes', icon: 'bi-file-earmark-ruled', badge: rfqs.length },
        {
          key: 'production',
          label: 'Active Orders & Jobs',
          icon: 'bi-gear-wide-connected',
          badge: orders.filter((o) => !['DELIVERED_ACCEPTED', 'ORDER_COMPLETED', 'CANCELLED'].includes(o.status)).length,
        },
      ],
    },
    {
      heading: 'CATALOGUE & MEDIA',
      items: [
        { key: 'catalogue', label: 'Pattern Catalogue', icon: 'bi-box-seam', badge: products.length },
        { key: 'media', label: 'Media & Image Hub', icon: 'bi-images' },
      ],
    },
    {
      heading: 'PLANT & PEOPLE',
      items: [
        { key: 'users', label: 'Team & User Accounts', icon: 'bi-people', badge: usersList.length },
        { key: 'inventory', label: 'Materials & Suppliers', icon: 'bi-boxes', badge: materials.length },
        { key: 'billing', label: 'GST Invoices & Support', icon: 'bi-receipt', badge: invoices.length },
        { key: 'audit', label: 'Settings & Activity Log', icon: 'bi-shield-check' },
      ],
    },
  ];

  const activeAdminTabLabel =
    adminSidebarGroups
      .flatMap((g) => g.items)
      .find((item) => item.key === tab)?.label || 'Overview & KPIs';

  return (
    <div className="kpc-portal-layout">
      <Sidebar
        mode="portal"
        role="ADMIN"
        user={user}
        companyInfo={companyInfo}
        customLogoUrl={customLogoUrl}
        activeKey={tab}
        onSelect={handleSelectTab}
        groups={adminSidebarGroups}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={onCloseMobileSidebar}
        onGoPublicHome={onGoPublicHome}
        onLogout={onLogout}
      />
      <div className="kpc-portal-main">
        <div className="kpc-portal-breadcrumb d-flex flex-wrap justify-content-between align-items-center gap-2 px-3 py-2 mb-3 bg-white border rounded-3 shadow-sm">
          <div className="d-flex align-items-center gap-2 small">
            <span className="text-muted fw-semibold">Operations</span>
            <span className="text-muted">/</span>
            <span className="fw-bold text-kpc-slate">{activeAdminTabLabel}</span>
            <span className="text-muted d-none d-md-inline">&middot; {cleanUserDisplayName(user.full_name)}</span>
          </div>
        </div>

      {connError && (
        <div className="alert alert-warning py-2 small d-flex justify-content-between align-items-center">
          <span><i className="bi bi-wifi-off me-2"></i>Backend API temporarily unreachable while syncing data.</span>
          <button className="btn btn-sm btn-kpc-cobalt" onClick={loadAll}>
            <i className="bi bi-arrow-clockwise me-1"></i>Reconnect
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`alert ${
            /error|invalid|must be|enter a valid|required|cannot|select a|insufficient/i.test(feedback)
              ? 'alert-danger'
              : 'alert-info'
          } py-2 small d-flex justify-content-between align-items-center`}
        >
          <span>{feedback}</span>
          <button className="btn-close btn-sm" onClick={() => setFeedback('')}></button>
        </div>
      )}

      {waActionBanner && (
        <div
          className={`alert ${waActionBanner.status === 'AUTO_SENT_API' ? 'alert-success' : 'alert-warning'} py-2 px-3 small d-flex flex-wrap justify-content-between align-items-center gap-2 shadow-sm`}
        >
          <div>
            <i className="bi bi-whatsapp me-2 fs-6 align-middle text-success"></i>
            <strong>
              {waActionBanner.status === 'AUTO_SENT_API'
                ? 'Official WhatsApp Auto-Sent via API:'
                : 'Official WhatsApp Ready for Customer:'}
            </strong>{' '}
            <span className="fw-semibold">{waActionBanner.customer_name}</span>
            {waActionBanner.customer_phone && (
              <span className="font-mono text-muted ms-1">(+{waActionBanner.customer_phone})</span>
            )}
            <span className="badge bg-white text-dark border ms-2">
              {WA_EVENT_LABELS[waActionBanner.event_type] || 'Customer Update'}
            </span>
          </div>
          <div className="d-flex align-items-center gap-2">
            {waActionBanner.wa_url && (
              <a
                href={waActionBanner.wa_url}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm btn-success fw-semibold text-nowrap"
              >
                <i className="bi bi-whatsapp me-1"></i>Send Official WhatsApp to Customer
              </a>
            )}
            <button
              type="button"
              className="btn-close btn-sm"
              aria-label="Dismiss WhatsApp prompt"
              onClick={() => setWaActionBanner(null)}
            ></button>
          </div>
        </div>
      )}

      {/* 1. KPI Dashboard */}
      {tab === 'dashboard' && (
        !kpis ? (
          <div className="kpc-card p-5 text-center text-muted small">
            <i className="bi bi-speedometer2 fs-3 d-block mb-2 text-kpc-cobalt"></i>
            Loading executive plant KPIs &amp; active shop-floor summary...
          </div>
        ) : (
        <div>
          <div className="row g-3 mb-4">
            <div className="col-md-3">
              <div className="kpc-card kpc-kpi-card accent-slate p-3">
                <div className="small text-muted">Revenue Collected</div>
                <div className="fs-4 fw-bold text-kpc-slate font-mono">{formatINR(kpis.total_collected_inr)}</div>
                <div className="small text-success font-mono">Order Book: {formatINR(kpis.order_book_value_inr)}</div>
              </div>
            </div>
            <div className="col-md-3">
              <div className="kpc-card kpc-kpi-card p-3">
                <div className="small text-muted">Pending RFQ Inquiries</div>
                <div className="fs-4 fw-bold text-kpc-cobalt font-mono">{kpis.pending_rfqs}</div>
                <div className="small text-muted font-mono">Total RFQs: {kpis.total_rfqs} | Quotes: {kpis.total_quotes}</div>
              </div>
            </div>
            <div className="col-md-3">
              <div className="kpc-card kpc-kpi-card accent-slate p-3">
                <div className="small text-muted">Active Shop-Floor Jobs</div>
                <div className="fs-4 fw-bold text-kpc-slate font-mono">{kpis.active_jobs}</div>
                <div className="small text-muted font-mono">Completed: {kpis.completed_jobs} | Issues: {kpis.open_issues}</div>
              </div>
            </div>
            <div className="col-md-3">
              <div className="kpc-card kpc-kpi-card accent-amber p-3">
                <div className="small text-muted">Low-Stock Material Alerts</div>
                <div className="fs-4 fw-bold text-kpc-amber font-mono">{kpis.low_stock_count}</div>
                <div className="small text-muted font-mono">Active Raw Materials: {materials.length}</div>
              </div>
            </div>
          </div>

          {kpis.low_stock_items.length > 0 && (
            <div className="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div>
                <strong>
                  <i className="bi bi-exclamation-triangle-fill me-2"></i>Raw Material Reorder Alerts:
                </strong>
                {kpis.low_stock_items.map((item) => (
                  <span key={item.code} className="badge bg-danger ms-2 font-mono">
                    {item.name}: {item.qty} {item.unit} (Min {item.reorder_level})
                  </span>
                ))}
              </div>
              <button className="btn btn-sm btn-kpc-amber" onClick={() => handleSelectTab('inventory')}>
                Open Smart Procurement
              </button>
            </div>
          )}

          <div className="kpc-card p-3 p-md-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
              <h6 className="fw-bold text-kpc-slate mb-0">Live Production Floor Overview</h6>
              <div className="d-flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-kpc-amber fw-semibold"
                  onClick={openDirectOrderModal}
                >
                  <i className="bi bi-plus-circle me-1"></i>Create Direct Factory Order
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-slate"
                  onClick={() => handleSelectTab('production')}
                >
                  Manage Orders &amp; Jobs ({orders.length})
                </button>
              </div>
            </div>
            <div className="d-grid gap-3">
              {orders.length === 0 ? (
                <div className="p-4 text-center text-muted small bg-light border rounded">
                  No production orders active yet. Accept a customer RFQ or click <strong>Create Direct Factory Order</strong> above to start shop-floor tracking.
                </div>
              ) : (
                orders.slice(0, 6).map((ord) => <AdminSimpleOrderTracker key={ord.id} order={ord} />)
              )}
            </div>
          </div>
        </div>
        )
      )}

      {/* 2. Customer RFQs & Itemised Engineering Quotations */}
      {tab === 'rfqs' && (() => {
        const openRfqs = rfqs.filter((r) => !['CANCELLED', 'CLOSED'].includes(r.status));
        const showRfqs = rfqSubTab === 'open_rfqs' || rfqSubTab === 'all';
        const showQuotes = rfqSubTab === 'quotes' || rfqSubTab === 'all';
        const visibleRfqs = rfqSubTab === 'open_rfqs' ? openRfqs : rfqs;

        return (
        <div className="d-grid gap-3">
          <SubTabBar
            tabs={[
              { key: 'open_rfqs', label: 'Open RFQs', icon: 'bi-inbox', badge: openRfqs.length },
              { key: 'quotes', label: 'Sent Quotations & Revisions', icon: 'bi-file-earmark-text', badge: quotes.length },
              { key: 'all', label: 'All', icon: 'bi-layers', badge: rfqs.length + quotes.length },
            ]}
            activeKey={rfqSubTab}
            onChange={setRfqSubTab}
          />

          {showRfqs && (
            <div className="d-grid gap-3">
              {visibleRfqs.length === 0 && (
                <div className="kpc-card p-5 text-center text-muted">
                  No open customer RFQs right now. Customer engineering requests with CAD files will appear here.
                </div>
              )}
              {visibleRfqs.map((r) => (
                <div key={r.id} className="kpc-card p-3">
                  <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
                    <div>
                      <span className="badge bg-kpc-slate me-2 font-mono">{r.rfq_number}</span>
                      <strong className="text-kpc-slate">{r.title}</strong>
                      <span className="badge bg-kpc-cobalt ms-2 font-mono">{r.status}</span>
                      {r.order_type && (
                        <span className="badge bg-light text-dark border ms-2 font-mono">
                          {r.order_type === 'STANDARD' ? 'Standard Reference' : 'Custom Drawing'}
                        </span>
                      )}
                      <div className="small text-muted mt-1">
                        Customer: <strong>{r.customer_company}</strong> ({r.customer_email}) |{' '}
                        {r.material_preference} | {r.pattern_type} |{' '}
                        <span className="font-mono">{r.length_mm}x{r.width_mm}x{r.height_mm} mm</span>
                      </div>
                      <div className="small font-mono text-muted">
                        Alloy: <strong>{r.casting_alloy || 'Grey Cast Iron'}</strong> | Shrinkage:{' '}
                        <strong>{r.shrinkage_allowance || '1.0%'}</strong> | Draft:{' '}
                        <strong>{r.draft_angle || '1.5°'}</strong> | Tol: <strong>{r.tolerance_spec}</strong> |{' '}
                        Core Box: <strong>{r.core_box_required ? `Yes (${r.core_boxes_count})` : 'No'}</strong> | Qty: {r.quantity}
                      </div>
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                      {r.documents.map((d) => (
                        <div key={d.id} className="btn-group btn-group-sm">
                          <button
                            className="btn btn-outline-kpc-cobalt"
                            onClick={() => setPreviewDoc({ doc: d, title: r.title })}
                          >
                            <i className="bi bi-eye me-1"></i>Preview {d.file_name}
                          </button>
                          <button
                            className="btn btn-outline-secondary"
                            onClick={() => handleDownloadCad(d)}
                            title="Download CAD file"
                          >
                            <i className="bi bi-download"></i>
                          </button>
                        </div>
                      ))}
                      {r.external_cad_url && (
                        <a
                          href={r.external_cad_url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm btn-outline-primary"
                        >
                          <i className="bi bi-cloud-arrow-down me-1"></i>Cloud CAD Link
                        </a>
                      )}
                      <button
                        className="btn btn-sm btn-kpc-amber"
                        onClick={() => openQuoteModal(r)}
                      >
                        <i className="bi bi-file-earmark-text me-1"></i>Enter Costing &amp; Send Quotation
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showQuotes && (
            quotes.length === 0 ? (
              <div className="kpc-card p-5 text-center text-muted">
                No quotations sent yet. Review an Open RFQ above to issue an official GST quotation.
              </div>
            ) : (
            <div className="kpc-card p-3">
              <h6 className="fw-bold text-kpc-slate">Sent Quotations &amp; Customer Negotiation Ledger ({quotes.length})</h6>
              <div className="table-responsive">
                <table className="table table-sm small align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Quote #</th>
                      <th>RFQ</th>
                      <th>Customer</th>
                      <th>Total (incl. GST)</th>
                      <th>Status</th>
                      <th>Customer Feedback / Target Price</th>
                      <th>Revision Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quotes.map((q) => (
                      <tr key={q.id}>
                        <td className="fw-bold font-mono">
                          {q.quote_number}
                          {q.revision_number > 1 && (
                            <span className="badge bg-info text-dark ms-1">R{q.revision_number}</span>
                          )}
                        </td>
                        <td className="font-mono">{q.rfq_number}</td>
                        <td>
                          <div>{q.customer_company}</div>
                          <div className="font-mono text-muted" style={{ fontSize: '0.72rem' }}>
                            Supply: {q.place_of_supply_state || 'Gujarat'} ({q.place_of_supply_code || '24'}) |{' '}
                            {q.tax_type === 'INTER_STATE_IGST' ? 'IGST 18%' : 'CGST 9% + SGST 9%'}
                          </div>
                        </td>
                        <td className="font-mono fw-semibold">{formatINR(q.total_inr)}</td>
                        <td>
                          <span className={`badge font-mono ${q.status === 'MODIFICATION_REQUESTED' ? 'bg-kpc-amber' : 'bg-kpc-slate'}`}>
                            {q.status}
                          </span>
                        </td>
                        <td>
                          <div>{q.customer_feedback || '—'}</div>
                          {q.target_price_inr && (
                            <div className="font-mono text-kpc-amber fw-bold">
                              Target Subtotal: {formatINR(q.target_price_inr)}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="d-flex flex-wrap gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-kpc-slate py-0"
                              onClick={() => setSelectedQuotePrint(q)}
                            >
                              <i className="bi bi-printer me-1"></i>A4 Quote
                            </button>
                            {q.status !== 'ACCEPTED' && q.status !== 'REJECTED' && (
                              <button
                                className="btn btn-sm btn-outline-kpc-cobalt py-0"
                                onClick={() => openReviseQuoteModal(q)}
                              >
                                <i className="bi bi-pencil-square me-1"></i>Revise &amp; Resend
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            )
          )}
        </div>
        );
      })()}

      {/* 3. Active & Pending Factory Orders + Completed History Ledger */}
      {tab === 'production' && (() => {
        const activeOrders = orders.filter(
          (o) => !['DELIVERED_ACCEPTED', 'ORDER_COMPLETED', 'CANCELLED'].includes(o.status)
        );
        const completedOrders = orders.filter((o) =>
          ['DELIVERED_ACCEPTED', 'ORDER_COMPLETED'].includes(o.status)
        );
        const cancelledOrders = orders.filter((o) => o.status === 'CANCELLED');

        return (
        <div className="d-grid gap-3">
          <div className="kpc-card p-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
              <h5 className="fw-bold text-kpc-slate mb-0">
                <i className="bi bi-gear-wide-connected text-kpc-cobalt me-2"></i>
                Workshop Orders &amp; Production Tracking
              </h5>
              <div className="small text-muted">
                Assign craftsmen, track fabrication from Pending to Completed, print Job Cards &amp; dispatch Challans.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-kpc-amber fw-semibold text-nowrap"
              onClick={openDirectOrderModal}
            >
              <i className="bi bi-plus-circle me-1"></i>+ Create Direct Factory Order
            </button>
          </div>

          <SubTabBar
            tabs={[
              {
                key: 'active',
                label: 'Active & Pending Factory Orders',
                icon: 'bi-hourglass-split',
                badge: activeOrders.length,
              },
              {
                key: 'completed',
                label: 'Completed & Delivered History',
                icon: 'bi-check2-circle',
                badge: completedOrders.length + cancelledOrders.length,
              },
            ]}
            activeKey={prodSubTab}
            onChange={setProdSubTab}
          />

          {/* Top Section: Active & Pending Factory Orders */}
          {prodSubTab === 'active' && (
          <div className="d-grid gap-3">

            {activeOrders.length === 0 ? (
              <div className="kpc-card p-4 p-md-5 text-center">
                <i className="bi bi-gear-wide-connected fs-2 text-kpc-cobalt d-block mb-2"></i>
                <h6 className="fw-bold text-kpc-slate mb-1">No Active Factory Orders Right Now</h6>
                <p className="text-muted small mb-3">
                  Orders appear here automatically when a buyer accepts a GST Quotation, or you can create a direct walk-in / telephone factory order right away.
                </p>
                <div className="d-flex flex-wrap justify-content-center gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-amber fw-semibold"
                    onClick={openDirectOrderModal}
                  >
                    <i className="bi bi-plus-circle me-1"></i>+ Create Direct Factory Order
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-kpc-slate"
                    onClick={() => handleSelectTab('rfqs')}
                  >
                    Review Customer RFQs ({rfqs.length})
                  </button>
                </div>
              </div>
            ) : (
              activeOrders.map((ord) => (
            <div key={ord.id} className="kpc-card p-3">
              <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
                <div>
                  <span className="badge bg-kpc-slate font-mono me-2">{ord.order_number}</span>
                  <strong>{ord.customer_company}</strong>
                  {(!ord.jobs || ord.jobs.length === 0 || !ord.jobs[0]?.assigned_employee_id) ? (
                    <span className="badge bg-secondary ms-2">Pending Assignment</span>
                  ) : ord.status === 'SHIPPED_IN_TRANSIT' ? (
                    <span className="badge bg-info text-dark ms-2">Dispatched</span>
                  ) : ord.jobs[0]?.simple_status === 'COMPLETED' ? (
                    <span className="badge bg-success ms-2">
                      Completed by {ord.jobs[0].assigned_employee_name}
                    </span>
                  ) : ord.jobs[0]?.simple_status === 'PENDING' ? (
                    <span className="badge bg-warning text-dark ms-2">
                      Pending with {ord.jobs[0].assigned_employee_name}
                    </span>
                  ) : (
                    <span className="badge bg-kpc-cobalt ms-2">
                      Assigned to {ord.jobs[0].assigned_employee_name}
                    </span>
                  )}
                  <span className={`badge ms-2 ${ord.payment_status === 'PAID' ? 'bg-success' : 'bg-warning text-dark'}`}>
                    Pay: {ord.payment_status}
                  </span>
                  {ord.notes && <div className="small text-muted mt-1">{ord.notes}</div>}
                </div>
                <div className="d-flex flex-wrap gap-2">
                  <button
                    className="btn btn-sm btn-kpc-slate"
                    onClick={() => setAssignModalOrder(ord)}
                  >
                    <i className="bi bi-person-gear me-1"></i>Assign / Reassign Job
                  </button>
                  <button
                    className="btn btn-sm btn-outline-kpc-cobalt"
                    onClick={() => openDispatchModal(ord)}
                  >
                    <i className="bi bi-truck me-1"></i>Dispatch &amp; LR Bilty
                  </button>
                  {ord.deliveries && ord.deliveries.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-dark"
                      onClick={() => setSelectedChallanOrder(ord)}
                    >
                      <i className="bi bi-printer me-1"></i>Delivery Challan
                    </button>
                  )}
                  <button
                    className="btn btn-sm btn-outline-danger"
                    onClick={() => handleAdminCancelOrder(ord.id)}
                  >
                    Cancel Order
                  </button>
                </div>
              </div>

              {ord.deliveries && ord.deliveries.length > 0 && (
                <div className="alert alert-light border py-2 px-3 small mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div>
                    <i className="bi bi-truck text-kpc-cobalt me-1"></i>
                    <strong>Challan {ord.deliveries[ord.deliveries.length - 1].challan_number}:</strong>{' '}
                    {ord.deliveries[ord.deliveries.length - 1].transporter_name} | LR:{' '}
                    <span className="font-mono">{ord.deliveries[ord.deliveries.length - 1].lr_number || 'N/A'}</span> | Vehicle:{' '}
                    <span className="font-mono">{ord.deliveries[ord.deliveries.length - 1].vehicle_number || 'N/A'}</span>
                  </div>
                </div>
              )}

              <AdminSimpleOrderTracker order={ord} />

              {ord.jobs.map((job) => (
                <div key={job.id} className="mt-2">
                  <div className="d-flex flex-wrap justify-content-end gap-2">
                    {job.simple_status === 'COMPLETED' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-warning text-dark py-0 fw-semibold"
                        onClick={() => handleReopenJob(job)}
                      >
                        <i className="bi bi-arrow-counterclockwise me-1"></i>Reopen to Pending
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-kpc-slate py-0"
                      onClick={() => setJobCardModalJob(job)}
                    >
                      <i className="bi bi-printer me-1"></i>Print Shop-Floor Job Card ({job.job_code})
                    </button>
                  </div>
                  {job.issues && job.issues.length > 0 && (
                    <div className="mt-2 p-2 border rounded bg-light small">
                      <strong className="text-danger">Shop-Floor Issues:</strong>
                      {job.issues.map((iss) => (
                        <div key={iss.id} className="d-flex justify-content-between align-items-center mt-1">
                          <span>
                            <span className="badge bg-warning text-dark me-1">{iss.severity}</span>
                            {iss.title} — <em>{iss.status}</em> ({iss.description})
                          </span>
                          {iss.status === 'OPEN' && (
                            <button
                              className="btn btn-sm btn-success py-0"
                              onClick={() => handleResolveIssue(iss)}
                            >
                              Resolve
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
              ))
            )}
          </div>
          )}

          {/* Bottom Section: Completed & Delivered Orders History */}
          {prodSubTab === 'completed' && (
          <div className="d-grid gap-3">
          <div className="kpc-card p-3 p-md-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
              <h5 className="fw-bold text-kpc-slate mb-0">
                <i className="bi bi-check2-circle text-success me-2"></i>
                Completed &amp; Delivered Orders History ({completedOrders.length})
              </h5>
              <span className="small text-muted">Permanent GST billing, dispatch &amp; job card ledger</span>
            </div>

            {completedOrders.length === 0 ? (
              <div className="p-4 text-center text-muted small bg-light border rounded">
                No completed &amp; delivered orders yet. Dispatched and buyer-accepted pattern orders are stored permanently here.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover align-middle small mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Order #</th>
                      <th>Buyer / Company</th>
                      <th>Pattern &amp; Material</th>
                      <th>Craftsman</th>
                      <th>Total Incl. GST</th>
                      <th>Payment Status</th>
                      <th>Completed Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {completedOrders.map((ord) => {
                      const job = ord.jobs?.[0] || null;
                      const matchingInv = invoices.find((inv) => inv.order_id === ord.id);
                      const patternTitle = ord.items?.[0]?.item_name || job?.title || ord.order_number;
                      const materialSpec = ord.items?.[0]?.material || job?.material_preference || 'Custom Tooling';
                      const doneDate = job?.completed_at || ord.deliveries?.[0]?.delivered_date || ord.created_at;
                      return (
                        <tr key={ord.id}>
                          <td className="fw-bold font-mono text-kpc-slate text-nowrap">{ord.order_number}</td>
                          <td className="fw-semibold">{ord.customer_company}</td>
                          <td>
                            <div className="fw-semibold text-kpc-slate">{patternTitle}</div>
                            <div className="text-muted">{materialSpec}</div>
                          </td>
                          <td>{job?.assigned_employee_name || 'Workshop Team'}</td>
                          <td className="fw-bold font-mono text-nowrap">{formatINR(ord.total_amount_inr)}</td>
                          <td>
                            <span className={`badge font-mono ${ord.payment_status === 'PAID' ? 'bg-success' : 'bg-warning text-dark'}`}>
                              {ord.payment_status}
                            </span>
                          </td>
                          <td className="font-mono text-nowrap">{formatAdminShortDate(doneDate)}</td>
                          <td>
                            <div className="d-flex flex-wrap gap-1">
                              {matchingInv && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-kpc-slate py-0 px-2 text-nowrap"
                                  onClick={() => setSelectedInvoice(matchingInv)}
                                >
                                  <i className="bi bi-printer me-1"></i>A4 GST Invoice
                                </button>
                              )}
                              {ord.deliveries && ord.deliveries.length > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-dark py-0 px-2 text-nowrap"
                                  onClick={() => setSelectedChallanOrder(ord)}
                                >
                                  <i className="bi bi-truck me-1"></i>Delivery Challan
                                </button>
                              )}
                              {job && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2 text-nowrap"
                                  onClick={() => setJobCardModalJob(job)}
                                >
                                  <i className="bi bi-card-text me-1"></i>Job Card
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {cancelledOrders.length > 0 && (
            <div className="kpc-card p-3">
              <h6 className="fw-bold text-muted small mb-2">Cancelled Orders ({cancelledOrders.length})</h6>
              <div className="d-flex flex-wrap gap-2 small">
                {cancelledOrders.map((c) => (
                  <span key={c.id} className="badge bg-light text-muted border font-mono">
                    {c.order_number} &middot; {c.customer_company}
                  </span>
                ))}
              </div>
            </div>
          )}
          </div>
          )}
        </div>
        );
      })()}

      {/* 4. Full-Width Pattern Catalogue Studio */}
      {tab === 'catalogue' && (
        <div className="d-grid gap-3">
          <div className="kpc-card p-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
              <h5 className="fw-bold text-kpc-slate mb-0">Pattern Catalogue</h5>
              <small className="text-muted">
                {products.length} Standard Reference Pattern{products.length === 1 ? '' : 's'} &bull;{' '}
                {categories.length} Categor{categories.length === 1 ? 'y' : 'ies'}
              </small>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-kpc-slate fw-semibold"
                onClick={() => setCatManagerOpen(true)}
              >
                <i className="bi bi-tags me-1"></i>Manage Categories
              </button>
              <button
                type="button"
                className="btn btn-sm btn-kpc-cobalt fw-semibold"
                onClick={openAddProductModal}
              >
                <i className="bi bi-plus-lg me-1"></i>Add New Pattern
              </button>
            </div>
          </div>

          <div className="kpc-card p-3">
            {products.length === 0 ? (
              <div className="text-center py-5 text-muted small bg-light border rounded">
                <i className="bi bi-box-seam fs-2 d-block mb-2 text-kpc-cobalt"></i>
                <div className="fw-semibold text-kpc-slate mb-1">No standard patterns in catalogue yet.</div>
                <div className="mb-3">Publish your first wooden, CNC aluminium, or core box pattern with real photos.</div>
                <button type="button" className="btn btn-sm btn-kpc-cobalt" onClick={openAddProductModal}>
                  <i className="bi bi-plus-lg me-1"></i>Add New Pattern
                </button>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-hover align-middle small mb-0">
                  <thead className="table-light">
                    <tr>
                      <th style={{ width: '92px' }}>Photo</th>
                      <th>SKU &amp; Pattern Title</th>
                      <th>Material &amp; Dimensions</th>
                      <th>Price &amp; Lead Time</th>
                      <th style={{ width: '110px' }}>Status</th>
                      <th className="text-end text-nowrap" style={{ width: '185px' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p) => {
                      const imgCount = (p.images || []).length;
                      return (
                        <tr key={p.id} className={p.status === 'HIDDEN' ? 'table-secondary opacity-75' : ''}>
                          <td>
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="rounded border d-block"
                              style={{ width: '64px', height: '46px', objectFit: 'cover', cursor: 'pointer' }}
                              onClick={() => openEditProductModal(p)}
                              title="Edit pattern & manage photos"
                            />
                            <div className="font-mono text-muted mt-1" style={{ fontSize: '0.68rem' }}>
                              {imgCount} {imgCount === 1 ? 'Photo' : 'Photos'}
                            </div>
                          </td>
                          <td>
                            <span className="badge bg-kpc-slate font-mono mb-1">{p.sku}</span>
                            <div className="fw-bold text-kpc-slate">{p.name}</div>
                            <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                              {p.category_name || 'Uncategorized'}
                              {p.pattern_type ? ` • ${p.pattern_type}` : ''}
                            </div>
                          </td>
                          <td>
                            <div className="fw-semibold text-kpc-slate">{p.material}</div>
                            <div className="text-muted font-mono" style={{ fontSize: '0.75rem' }}>
                              {p.dimensions_mm}
                            </div>
                            {p.tolerance_grade && (
                              <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                {p.tolerance_grade}
                              </div>
                            )}
                          </td>
                          <td className="font-mono">
                            <div className="fw-semibold text-kpc-slate">{formatINR(p.base_price_inr)}</div>
                            <small className="text-muted">{p.lead_time_days} days</small>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`btn btn-sm py-0 font-mono ${p.status === 'ACTIVE' ? 'btn-outline-success' : 'btn-outline-secondary'}`}
                              onClick={() => handleToggleProductVisibility(p.id)}
                            >
                              {p.status}
                            </button>
                          </td>
                          <td className="text-end text-nowrap">
                            <div className="d-inline-flex flex-nowrap align-items-center gap-1">
                              <button
                                type="button"
                                className="btn btn-sm btn-kpc-cobalt py-1 px-2 text-nowrap"
                                onClick={() => openEditProductModal(p)}
                              >
                                <i className="bi bi-pencil-square me-1"></i>Edit &amp; Photos
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger py-1 px-2 text-nowrap"
                                onClick={() => handleDeleteProduct(p)}
                                title="Delete Pattern"
                              >
                                <i className="bi bi-trash"></i>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Inventory & Smart Procurement POs */}
      {tab === 'inventory' && (
        <div className="d-grid gap-3">
          <SubTabBar
            tabs={[
              { key: 'materials', label: 'Raw Material Stock', icon: 'bi-boxes', badge: materials.length },
              { key: 'suppliers', label: 'Suppliers Directory', icon: 'bi-building', badge: suppliers.length },
              { key: 'pos', label: 'Supplier Purchase Orders', icon: 'bi-receipt', badge: pos.length },
            ]}
            activeKey={invSubTab}
            onChange={setInvSubTab}
          />

          {/* Sub-tab 1: Raw Material Stock (100% Full Width + Collapsible Form) */}
          {invSubTab === 'materials' && (
            <div className="d-grid gap-3">
              {(materialFormOpen || editingMaterial) && (
                <form noValidate onSubmit={handleSaveMaterial} className="kpc-card p-3 border-kpc-cobalt">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h6 className="fw-bold text-kpc-slate mb-0">
                      {editingMaterial ? `Edit Material (${editingMaterial.code})` : 'Add Raw Material'}
                    </h6>
                    <button type="button" className="btn btn-sm btn-outline-secondary py-0" onClick={resetMaterialForm}>
                      Close
                    </button>
                  </div>
                  <div className="row g-2">
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Code *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm font-mono"
                        placeholder="RM-TEAK-01"
                        value={materialForm.code}
                        onChange={(e) => setMaterialForm({ ...materialForm, code: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small mb-0">Name *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="Burma Teak / Al 6061"
                        value={materialForm.name}
                        onChange={(e) => setMaterialForm({ ...materialForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Category *</label>
                      <input
                        type="text"
                        list="kpcMaterialCategories"
                        className="form-control form-control-sm"
                        placeholder="Timber / Alloy"
                        value={materialForm.category}
                        onChange={(e) => setMaterialForm({ ...materialForm, category: e.target.value })}
                        required
                      />
                      <datalist id="kpcMaterialCategories">
                        <option value="Timber" />
                        <option value="Metal Alloy" />
                        <option value="Resin / Coating" />
                        <option value="Consumables" />
                      </datalist>
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Unit *</label>
                      <input
                        type="text"
                        list="kpcMaterialUnits"
                        className="form-control form-control-sm"
                        placeholder="CFT / Kg / Ltr"
                        value={materialForm.unit}
                        onChange={(e) => setMaterialForm({ ...materialForm, unit: e.target.value })}
                        required
                      />
                      <datalist id="kpcMaterialUnits">
                        <option value="CFT" />
                        <option value="Kg" />
                        <option value="Ltr" />
                        <option value="Set" />
                      </datalist>
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small mb-0">Rate (₹) *</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 4200"
                        value={materialForm.unit_cost_inr}
                        onChange={(e) => setMaterialForm({ ...materialForm, unit_cost_inr: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Qty On Hand</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control form-control-sm font-mono"
                        placeholder="0"
                        value={materialForm.initial_quantity}
                        onChange={(e) => setMaterialForm({ ...materialForm, initial_quantity: e.target.value })}
                      />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Reorder At</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 10"
                        value={materialForm.reorder_level}
                        onChange={(e) => setMaterialForm({ ...materialForm, reorder_level: e.target.value })}
                      />
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small mb-0">Bay / Location</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. Odhav Unit-1 Timber Bay"
                        value={materialForm.warehouse_location}
                        onChange={(e) => setMaterialForm({ ...materialForm, warehouse_location: e.target.value })}
                      />
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small mb-0">Supplier</label>
                      <select
                        className="form-select form-select-sm"
                        value={materialForm.supplier_id}
                        onChange={(e) => setMaterialForm({ ...materialForm, supplier_id: e.target.value })}
                      >
                        <option value="">Direct Purchase</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-2 d-flex align-items-end">
                      <button type="submit" className="btn btn-sm btn-kpc-cobalt w-100 fw-semibold">
                        {editingMaterial ? 'Save Changes' : 'Add Material'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="kpc-card p-3 p-md-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                  <h6 className="fw-bold text-kpc-slate mb-0">
                    Raw Material &amp; Inventory Stock — Odhav Store ({materials.length})
                  </h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-cobalt fw-semibold"
                    onClick={() => {
                      if (materialFormOpen && !editingMaterial) {
                        setMaterialFormOpen(false);
                      } else {
                        resetMaterialForm();
                        setMaterialFormOpen(true);
                      }
                    }}
                  >
                    <i className={`bi ${materialFormOpen && !editingMaterial ? 'bi-dash-circle' : 'bi-plus-circle'} me-1`}></i>
                    {materialFormOpen && !editingMaterial ? 'Hide Form' : '+ Add Raw Material'}
                  </button>
                </div>
                {materials.length === 0 ? (
                  <div className="text-muted small py-4 text-center bg-light border rounded">
                    No raw materials added yet. Click &quot;+ Add Raw Material&quot; above to enter timber, alloy blocks, or resin stock.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-sm table-hover align-middle small mb-0">
                      <thead className="table-light">
                        <tr>
                          <th>Code</th>
                          <th>Material</th>
                          <th>On Hand</th>
                          <th>Rate</th>
                          <th>Supplier</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {materials.map((m) => (
                          <tr key={m.id}>
                            <td className="fw-bold font-mono text-nowrap">{m.code}</td>
                            <td>
                              <div className="fw-semibold">{m.name}</div>
                              <small className="text-muted">{m.warehouse_location}</small>
                            </td>
                            <td className="font-mono text-nowrap">{m.quantity_on_hand} {m.unit}</td>
                            <td className="font-mono text-nowrap">{formatINR(m.unit_cost_inr)}</td>
                            <td>{m.supplier_name}</td>
                            <td>
                              {m.is_low_stock ? (
                                <div className="d-flex align-items-center gap-1 flex-wrap">
                                  <span className="badge bg-danger font-mono">LOW</span>
                                  <button
                                    className="btn btn-sm btn-kpc-amber py-0"
                                    onClick={() => handleAutoCreatePO(m.id)}
                                  >
                                    Auto-PO
                                  </button>
                                </div>
                              ) : (
                                <span className="badge bg-success">OK</span>
                              )}
                            </td>
                            <td className="text-nowrap">
                              <div className="d-flex gap-1">
                                <button className="btn btn-sm btn-outline-success py-0" onClick={() => handleAdjustStock(m.id, 10)}>+10</button>
                                <button className="btn btn-sm btn-outline-danger py-0" onClick={() => handleAdjustStock(m.id, -5)}>-5</button>
                                <button
                                  className="btn btn-sm btn-outline-kpc-cobalt py-0"
                                  onClick={() => {
                                    setEditingMaterial(m);
                                    setMaterialFormOpen(true);
                                    setMaterialForm({
                                      code: m.code,
                                      name: m.name,
                                      category: m.category,
                                      unit: m.unit,
                                      unit_cost_inr: String(m.unit_cost_inr),
                                      reorder_level: String(m.reorder_level),
                                      initial_quantity: String(m.quantity_on_hand),
                                      warehouse_location: m.warehouse_location || 'Odhav Unit-1',
                                      supplier_id: m.supplier_id ? String(m.supplier_id) : '',
                                    });
                                  }}
                                >
                                  <i className="bi bi-pencil me-1"></i>Edit
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-danger py-0"
                                  onClick={() => handleDeleteMaterial(m.id)}
                                  title="Delete material"
                                >
                                  <i className="bi bi-trash"></i>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sub-tab 2: Suppliers Directory (100% Full Width + Collapsible Form) */}
          {invSubTab === 'suppliers' && (
            <div className="d-grid gap-3">
              {(supplierFormOpen || editingSupplier) && (
                <form ref={supplierFormRef} noValidate onSubmit={handleSaveSupplier} className="kpc-card p-3 border-kpc-cobalt">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h6 className="fw-bold text-kpc-slate mb-0">
                      {editingSupplier ? `Edit Supplier (${editingSupplier.name})` : 'Add Raw Material Supplier'}
                    </h6>
                    <button type="button" className="btn btn-sm btn-outline-secondary py-0" onClick={() => { resetSupplierForm(); setSupplierErrors({}); }}>
                      Close
                    </button>
                  </div>
                  <div className="row g-2">
                    <div className="col-md-3 kpc-field-wrap">
                      <label className="form-label small mb-0">Supplier Company Name *</label>
                      <input
                        data-field="name"
                        type="text"
                        className={`form-control form-control-sm ${supplierErrors.name ? 'is-invalid' : ''}`}
                        value={supplierForm.name}
                        onChange={(e) => {
                          setSupplierForm({ ...supplierForm, name: e.target.value });
                          if (supplierErrors.name) setSupplierErrors({});
                        }}
                        required
                      />
                      <FieldErrorBubble message={supplierErrors.name} />
                    </div>
                    <div className="col-md-2 kpc-field-wrap">
                      <label className="form-label small mb-0">Phone *</label>
                      <input
                        data-field="phone"
                        type="tel"
                        inputMode="numeric"
                        className={`form-control form-control-sm font-mono ${supplierErrors.phone ? 'is-invalid' : ''}`}
                        placeholder="e.g. 8128884549"
                        value={supplierForm.phone}
                        onChange={(e) => {
                          setSupplierForm({ ...supplierForm, phone: sanitizeMobileDigits(e.target.value) });
                          if (supplierErrors.phone) setSupplierErrors({});
                        }}
                        required
                      />
                      <FieldErrorBubble message={supplierErrors.phone} />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small mb-0">Contact Person</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={supplierForm.contact_person}
                        onChange={(e) => setSupplierForm({ ...supplierForm, contact_person: e.target.value })}
                      />
                    </div>
                    <div className="col-md-3 kpc-field-wrap">
                      <label className="form-label small mb-0">GSTIN</label>
                      <input
                        data-field="gstin"
                        type="text"
                        maxLength={15}
                        className={`form-control form-control-sm font-mono ${supplierErrors.gstin ? 'is-invalid' : ''}`}
                        value={supplierForm.gstin}
                        onChange={(e) => {
                          setSupplierForm({ ...supplierForm, gstin: e.target.value.toUpperCase() });
                          if (supplierErrors.gstin) setSupplierErrors({});
                        }}
                      />
                      <FieldErrorBubble message={supplierErrors.gstin} />
                    </div>
                    <div className="col-md-2 kpc-field-wrap">
                      <label className="form-label small mb-0">City *</label>
                      <input
                        data-field="city"
                        type="text"
                        className={`form-control form-control-sm ${supplierErrors.city ? 'is-invalid' : ''}`}
                        placeholder="e.g. Ahmedabad"
                        value={supplierForm.city}
                        onChange={(e) => {
                          setSupplierForm({ ...supplierForm, city: e.target.value });
                          if (supplierErrors.city) setSupplierErrors({});
                        }}
                      />
                      <FieldErrorBubble message={supplierErrors.city} />
                    </div>
                    <div className="col-md-4 kpc-field-wrap">
                      <label className="form-label small mb-0">Email</label>
                      <input
                        data-field="email"
                        type="email"
                        className={`form-control form-control-sm ${supplierErrors.email ? 'is-invalid' : ''}`}
                        value={supplierForm.email}
                        onChange={(e) => {
                          setSupplierForm({ ...supplierForm, email: e.target.value });
                          if (supplierErrors.email) setSupplierErrors({});
                        }}
                      />
                      <FieldErrorBubble message={supplierErrors.email} />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label small mb-0">Address</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={supplierForm.address}
                        onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })}
                      />
                    </div>
                    <div className="col-md-2 d-flex align-items-end">
                      <button type="submit" className="btn btn-sm btn-kpc-slate w-100 fw-semibold">
                        {editingSupplier ? 'Save Changes' : 'Add Supplier'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="kpc-card p-3 p-md-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                  <h6 className="fw-bold text-kpc-slate mb-0">Verified Suppliers Directory ({suppliers.length})</h6>
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-slate fw-semibold"
                    onClick={() => {
                      if (supplierFormOpen && !editingSupplier) {
                        setSupplierFormOpen(false);
                      } else {
                        resetSupplierForm();
                        setSupplierFormOpen(true);
                      }
                    }}
                  >
                    <i className={`bi ${supplierFormOpen && !editingSupplier ? 'bi-dash-circle' : 'bi-plus-circle'} me-1`}></i>
                    {supplierFormOpen && !editingSupplier ? 'Hide Form' : '+ Add Supplier'}
                  </button>
                </div>
                {suppliers.length === 0 ? (
                  <div className="text-muted small py-4 text-center bg-light border rounded">
                    No suppliers configured yet. Click &quot;+ Add Supplier&quot; to add timber, CNC billet, or foundry coating vendors.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-sm table-hover align-middle small mb-0">
                      <thead className="table-light">
                        <tr>
                          <th>Supplier</th>
                          <th>Contact</th>
                          <th>GSTIN</th>
                          <th>City</th>
                          <th>Email</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {suppliers.map((s) => (
                          <tr key={s.id}>
                            <td className="fw-semibold">{s.name}</td>
                            <td>
                              <div>{s.contact_person || '—'}</div>
                              <small className="text-muted font-mono">{s.phone}</small>
                            </td>
                            <td className="font-mono">{s.gstin || '—'}</td>
                            <td>{s.city}</td>
                            <td className="text-muted">{s.email || '—'}</td>
                            <td className="text-nowrap">
                              <div className="d-flex gap-1">
                                <button
                                  className="btn btn-sm btn-outline-kpc-cobalt py-0"
                                  onClick={() => {
                                    setEditingSupplier(s);
                                    setSupplierFormOpen(true);
                                    setSupplierForm({
                                      name: s.name || '',
                                      gstin: s.gstin || '',
                                      contact_person: s.contact_person || '',
                                      phone: sanitizeMobileDigits(s.phone || ''),
                                      email: s.email || '',
                                      address: s.address || '',
                                      city: s.city || 'Ahmedabad',
                                    });
                                  }}
                                >
                                  <i className="bi bi-pencil me-1"></i>Edit
                                </button>
                                <button
                                  className="btn btn-sm btn-outline-danger py-0"
                                  onClick={() => handleDeleteSupplier(s.id)}
                                  title="Delete supplier"
                                >
                                  <i className="bi bi-trash"></i>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sub-tab 3: Supplier Purchase Orders */}
          {invSubTab === 'pos' && (
            <div className="row g-4">
              <div className="col-lg-5">
                <form noValidate onSubmit={handleCreatePO} className="kpc-card p-3">
                  <h6 className="fw-bold text-kpc-slate">Issue Supplier Purchase Order</h6>
                  <div className="mb-2">
                    <label className="form-label small">Supplier</label>
                    <select
                      className="form-select form-select-sm"
                      value={newPO.supplier_id}
                      onChange={(e) => setNewPO({ ...newPO, supplier_id: e.target.value })}
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-2">
                    <label className="form-label small">Raw Material</label>
                    <select
                      className="form-select form-select-sm"
                      value={newPO.raw_material_id}
                      onChange={(e) => setNewPO({ ...newPO, raw_material_id: e.target.value })}
                    >
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
                      ))}
                    </select>
                  </div>
                  <div className="row g-2 mb-3">
                    <div className="col-4">
                      <label className="form-label small">Quantity *</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 25"
                        value={newPO.quantity}
                        onChange={(e) => setNewPO({ ...newPO, quantity: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-4">
                      <label className="form-label small">Unit Rate (₹) *</label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 420"
                        value={newPO.unit_price_inr}
                        onChange={(e) => setNewPO({ ...newPO, unit_price_inr: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-4">
                      <label className="form-label small">Expected Date</label>
                      <input
                        type="date"
                        className="form-control form-control-sm font-mono"
                        value={newPO.expected_date}
                        onChange={(e) => setNewPO({ ...newPO, expected_date: e.target.value })}
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-sm btn-kpc-slate w-100">Create Purchase Order</button>
                </form>
              </div>
              <div className="col-lg-7">
                <div className="kpc-card p-3">
                  <h6 className="fw-bold text-kpc-slate">Purchase Orders &amp; Supplier Invoices ({pos.length})</h6>
                  {pos.length === 0 ? (
                    <div className="text-muted small py-4 text-center bg-light border rounded mt-2">
                      No purchase orders issued yet. Add a supplier and raw material first to issue POs.
                    </div>
                  ) : (
                  <div className="table-responsive">
                  <table className="table table-sm table-hover align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>PO #</th>
                        <th>Supplier</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pos.map((p) => (
                        <tr key={p.id}>
                          <td className="fw-bold font-mono">{p.po_number}</td>
                          <td>{p.supplier_name}</td>
                          <td className="font-mono">{formatINR(p.total_amount_inr)}</td>
                          <td><span className="badge bg-kpc-slate font-mono">{p.status}</span></td>
                          <td>
                            {p.status !== 'RECEIVED' ? (
                              <button className="btn btn-sm btn-success py-0" onClick={() => handleReceivePO(p.id)}>
                                Receive Goods
                              </button>
                            ) : (
                              <span className="text-success">Stocked</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. Billing & Support (3 Structured Sub-Tabs) */}
      {tab === 'billing' && (() => {
        const openTicketsCount =
          inquiries.filter((i) => i.status !== 'RESOLVED').length +
          complaints.filter((c) => c.status !== 'RESOLVED').length;

        return (
        <div className="d-grid gap-3">
          <SubTabBar
            tabs={[
              { key: 'invoices', label: 'Customer GST Invoices', icon: 'bi-receipt-cutoff', badge: invoices.length },
              { key: 'payments', label: 'Payments Ledger', icon: 'bi-credit-card', badge: payments.length },
              {
                key: 'support',
                label: 'Customer Inquiries & QA Tickets',
                icon: 'bi-headset',
                badge: openTicketsCount > 0 ? `${openTicketsCount} Open` : inquiries.length + complaints.length,
                badgeClass: openTicketsCount > 0 ? 'bg-danger text-white' : '',
              },
            ]}
            activeKey={billingSubTab}
            onChange={setBillingSubTab}
          />

          {billingSubTab === 'invoices' && (
            <div className="kpc-card p-3 p-md-4">
              <h6 className="fw-bold text-kpc-slate">Customer GST Invoices ({invoices.length})</h6>
              {invoices.length === 0 ? (
                <div className="text-muted small py-4 text-center bg-light border rounded mt-2">
                  No GST Tax Invoices generated yet. Invoices are automatically issued on quotation acceptance or direct walk-in order creation.
                </div>
              ) : (
              <div className="table-responsive">
              <table className="table table-sm table-hover align-middle small mb-0">
                <thead className="table-light">
                  <tr>
                    <th>Invoice #</th>
                    <th>Buyer &amp; Place of Supply</th>
                    <th>Tax Regime</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Status</th>
                    <th>Print</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="fw-bold font-mono text-nowrap">{inv.invoice_number}</td>
                      <td>
                        <div>{inv.buyer.company_name}</div>
                        <div className="font-mono text-muted" style={{ fontSize: '0.72rem' }}>
                          {inv.buyer.place_of_supply || `${inv.place_of_supply_state || 'Gujarat'} (${inv.place_of_supply_code || '24'})`}
                        </div>
                      </td>
                      <td className="font-mono">
                        {inv.tax_type === 'INTER_STATE_IGST' || Number(inv.igst_inr || 0) > 0
                          ? `IGST ${formatINR(inv.igst_inr)}`
                          : `CGST ${formatINR(inv.cgst_inr)} + SGST ${formatINR(inv.sgst_inr)}`}
                      </td>
                      <td className="font-mono text-nowrap">{formatINR(inv.total_amount_inr)}</td>
                      <td className="font-mono text-nowrap">{formatINR(inv.paid_amount_inr)}</td>
                      <td><span className="badge bg-kpc-slate font-mono">{inv.status}</span></td>
                      <td className="text-nowrap">
                        <button className="btn btn-sm btn-outline-kpc-slate py-0" onClick={() => setSelectedInvoice(inv)}>
                          View GST Invoice
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              )}
            </div>
          )}

          {billingSubTab === 'payments' && (
            <div className="kpc-card p-3 p-md-4">
              <h6 className="fw-bold text-kpc-slate mb-3">Payments Ledger ({payments.length})</h6>
              {payments.length === 0 ? (
                <div className="text-muted small py-4 text-center bg-light border rounded">
                  No advance or final payments recorded yet.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Payment Ref / UTR</th>
                        <th>Order #</th>
                        <th>Method</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => (
                        <tr key={p.id}>
                          <td className="fw-bold font-mono">{p.payment_ref}</td>
                          <td className="font-mono">{p.order_number}</td>
                          <td>{p.method}</td>
                          <td className="fw-bold text-success font-mono">{formatINR(p.amount_inr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {billingSubTab === 'support' && (
            <div className="row g-4">
              <div className="col-md-6">
                <div className="kpc-card p-3 h-100">
                  <h6 className="fw-bold text-kpc-slate mb-2">Customer Inquiries ({inquiries.length})</h6>
                  {inquiries.length === 0 ? (
                    <div className="text-muted small py-3 text-center bg-light border rounded mt-2">
                      No customer support inquiries received yet.
                    </div>
                  ) : (
                  <div className="d-grid gap-2">
                  {inquiries.map((i) => (
                    <div key={i.id} className="border rounded p-2 small bg-white">
                      <div className="d-flex justify-content-between align-items-start gap-2">
                        <div>
                          <strong>{i.subject}</strong> — {i.name} <span className="text-muted font-mono">({i.email})</span>
                        </div>
                        <span className={`badge font-mono ${i.status === 'RESOLVED' ? 'bg-success' : i.status === 'RESPONDED' ? 'bg-kpc-cobalt' : 'bg-secondary'}`}>
                          {i.status}
                        </span>
                      </div>
                      <div className="text-muted mt-1">{i.message}</div>
                      {i.admin_reply && (
                        <div className="text-success mt-1 p-1 px-2 bg-light rounded border">
                          <strong>KPC Reply:</strong> {i.admin_reply}
                        </div>
                      )}
                      <div className="mt-2">
                        <button className="btn btn-sm btn-outline-kpc-cobalt py-0" onClick={() => handleReplyInquiry(i)}>
                          <i className="bi bi-reply me-1"></i>{i.admin_reply ? 'Update Reply' : 'Reply'}
                        </button>
                      </div>
                    </div>
                  ))}
                  </div>
                  )}
                </div>
              </div>
              <div className="col-md-6">
                <div className="kpc-card p-3 h-100">
                  <h6 className="fw-bold text-kpc-slate mb-2">Order Complaints &amp; QA Support Tickets ({complaints.length})</h6>
                  {complaints.length === 0 ? (
                    <div className="text-muted small py-3 text-center bg-light border rounded mt-2">
                      No customer QA complaints or order tickets raised yet.
                    </div>
                  ) : (
                    <div className="d-grid gap-2">
                      {complaints.map((c) => (
                        <div key={c.id} className="small border rounded p-2 bg-white">
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <strong>{c.subject}</strong>
                            <span className={`badge font-mono ${c.status === 'RESOLVED' ? 'bg-success' : 'bg-warning text-dark'}`}>
                              {c.status}
                            </span>
                          </div>
                          <div className="text-muted mt-1">{c.description}</div>
                          {c.customer_name && (
                            <div className="font-mono text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                              Buyer: {c.customer_name} {c.order_id ? `• Order #${c.order_id}` : ''}
                            </div>
                          )}
                          {c.resolution && (
                            <div className="text-success mt-1 p-1 px-2 bg-success bg-opacity-10 rounded border border-success">
                              <strong>Resolution:</strong> {c.resolution}
                            </div>
                          )}
                          <div className="mt-2">
                            <button
                              className="btn btn-sm btn-kpc-cobalt py-0"
                              onClick={() => handleOpenResolveComplaint(c)}
                            >
                              <i className="bi bi-check2-circle me-1"></i>{c.resolution ? 'Update Resolution' : 'Resolve / Reply'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* 7. Audit, Company Branding, GST Bank, WhatsApp & Security (5 Structured Sub-Tabs) */}
      {tab === 'audit' && (() => {
        const normalizedDraftEmail = (adminProfileForm.email || '').trim().toLowerCase();
        const currentEmail = (user?.email || '').trim().toLowerCase();
        const isEmailChanged = Boolean(normalizedDraftEmail && normalizedDraftEmail !== currentEmail);

        const handleSaveAdminProfile = async (e) => {
          e.preventDefault();
          setAdminProfileFeedback({ text: '', type: 'info' });
          const firstErr = findFirstFieldError(
            [
              { field: 'full_name', error: validateMinLength(adminProfileForm.full_name, 2, 'Full Name / Title') },
              { field: 'email', error: validateEmailFormat(adminProfileForm.email, true, 'Admin Login Email') },
              { field: 'phone', error: validateIndianPhone(adminProfileForm.phone, false, 'Personal Mobile Number') },
              ...(isEmailChanged
                ? [
                    {
                      field: 'current_password',
                      error: !adminProfileForm.current_password.trim()
                        ? 'Enter current password to confirm changing your login email.'
                        : null,
                    },
                  ]
                : []),
            ],
            adminProfileFormRef
          );
          if (firstErr) {
            setAdminProfileErrors({ [firstErr.field]: firstErr.message });
            return;
          }
          setAdminProfileErrors({});
          setSavingAdminProfile(true);
          try {
            const res = await apiFetch('/api/auth/profile', {
              method: 'PUT',
              body: JSON.stringify({
                full_name: adminProfileForm.full_name.trim(),
                email: normalizedDraftEmail,
                phone: sanitizeMobileDigits(adminProfileForm.phone) || null,
                ...(isEmailChanged ? { current_password: adminProfileForm.current_password } : {}),
              }),
            });
            onUserUpdated?.(res);
            setAdminProfileForm((prev) => ({ ...prev, current_password: '' }));
            setAdminProfileFeedback({
              text: 'Admin account profile updated. Session refreshed seamlessly.',
              type: 'success',
            });
            setFeedback('My Admin Account Profile updated successfully.');
            await loadAll(true);
          } catch (err) {
            setAdminProfileFeedback({ text: err.message || 'Unable to update profile.', type: 'danger' });
          } finally {
            setSavingAdminProfile(false);
          }
        };

        const filteredAuditLogs = auditLogs.filter((l) => {
          const actionText = `${l.action || ''} ${l.entity_type || ''}`.toUpperCase();
          if (auditFilter === 'AUTH') {
            if (!/(LOGIN|REGISTER|PASSWORD|USER|PROFILE|ACCOUNT|AUTH)/.test(actionText)) return false;
          } else if (auditFilter === 'ORDERS') {
            if (!/(RFQ|QUOTE|QUOTATION|ORDER|JOB|DISPATCH|INVOICE|PAYMENT|ISSUE|CHALLAN)/.test(actionText)) return false;
          } else if (auditFilter === 'CATALOGUE') {
            if (!/(PRODUCT|CATEGORY|MEDIA|COMPANY|SETTING|MATERIAL|SUPPLIER|BACKUP|WHATSAPP)/.test(actionText)) return false;
          }
          if (auditSearch.trim()) {
            const q = auditSearch.trim().toLowerCase();
            const hay = `${formatActivityAction(l.action)} ${formatActivityDetails(l)} ${l.actor_email} ${ROLE_DISPLAY_LABELS[l.actor_role] || l.actor_role}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const auditTabs = [
          { key: 'profile', label: 'My Profile & Security', icon: 'bi-person-badge' },
          { key: 'company', label: 'Company & Website Branding', icon: 'bi-building-gear' },
          { key: 'gst_bank', label: 'GST, Taxation & Invoice Bank', icon: 'bi-bank' },
          {
            key: 'whatsapp',
            label: 'Customer WhatsApp',
            icon: 'bi-whatsapp',
            badge: whatsappLogs.length,
          },
          {
            key: 'audit_backups',
            label: 'Activity Log & Data Backup',
            icon: 'bi-shield-check',
            badge: auditLogs.length,
          },
        ];

        return (
          <div className="d-grid gap-3">
            <SubTabBar tabs={auditTabs} activeKey={auditSubTab} onChange={setAuditSubTab} />

            {/* Sub-tab 1: My Profile & Security */}
            {auditSubTab === 'profile' && (
              <div className="row g-4 align-items-stretch">
                <div className="col-lg-6">
                  <div id="admin-personal-profile" className="kpc-card p-3 p-md-4 border-kpc-cobalt h-100">
                    <div className="d-flex justify-content-between align-items-center mb-2">
                      <h6 className="fw-bold text-kpc-slate mb-0">
                        <i className="bi bi-person-badge me-2 text-kpc-cobalt"></i>
                        My Admin Account Profile (Proprietor Login Details)
                      </h6>
                      <span className="badge bg-kpc-slate font-mono" style={{ fontSize: '0.68rem' }}>SELF-ONLY</span>
                    </div>
                    <p className="text-muted mb-3" style={{ fontSize: '0.8rem' }}>
                      Update your own Proprietor display name, login email, and personal mobile without affecting other staff or buyer records.
                    </p>
                    {adminProfileFeedback.text && (
                      <div className={`alert alert-${adminProfileFeedback.type} py-2 small mb-2`}>
                        {adminProfileFeedback.text}
                      </div>
                    )}
                    <form ref={adminProfileFormRef} noValidate onSubmit={handleSaveAdminProfile} className="d-grid gap-2">
                      <div className="kpc-field-wrap">
                        <label className="form-label small fw-semibold mb-1">Full Name / Title *</label>
                        <input
                          data-field="full_name"
                          type="text"
                          className={`form-control form-control-sm ${adminProfileErrors.full_name ? 'is-invalid' : ''}`}
                          placeholder="Kaushik Mistry (Proprietor)"
                          value={adminProfileForm.full_name}
                          onChange={(e) => {
                            setAdminProfileForm((prev) => ({ ...prev, full_name: e.target.value }));
                            if (adminProfileErrors.full_name) setAdminProfileErrors({});
                          }}
                          required
                        />
                        <FieldErrorBubble message={adminProfileErrors.full_name} />
                      </div>
                      <div className="kpc-field-wrap">
                        <label className="form-label small fw-semibold mb-1">Admin Login Email *</label>
                        <input
                          data-field="email"
                          type="email"
                          className={`form-control form-control-sm font-mono ${adminProfileErrors.email ? 'is-invalid' : ''}`}
                          placeholder="owner@company.com"
                          value={adminProfileForm.email}
                          onChange={(e) => {
                            setAdminProfileForm((prev) => ({ ...prev, email: e.target.value }));
                            if (adminProfileErrors.email) setAdminProfileErrors({});
                          }}
                          required
                        />
                        <FieldErrorBubble message={adminProfileErrors.email} />
                      </div>
                      <div className="kpc-field-wrap">
                        <label className="form-label small fw-semibold mb-1">Personal Mobile Number</label>
                        <input
                          data-field="phone"
                          type="tel"
                          inputMode="numeric"
                          className={`form-control form-control-sm font-mono ${adminProfileErrors.phone ? 'is-invalid' : ''}`}
                          placeholder="e.g. 8128884549"
                          value={adminProfileForm.phone}
                          onChange={(e) => {
                            setAdminProfileForm((prev) => ({ ...prev, phone: sanitizeMobileDigits(e.target.value) }));
                            if (adminProfileErrors.phone) setAdminProfileErrors({});
                          }}
                        />
                        <FieldErrorBubble message={adminProfileErrors.phone} />
                      </div>
                      {isEmailChanged && (
                        <div className="p-2 rounded bg-light border border-warning-subtle">
                          <PasswordInput
                            dataField="current_password"
                            label="Current Password *"
                            className={`form-control form-control-sm ${adminProfileErrors.current_password ? 'is-invalid' : ''}`}
                            placeholder="Confirm password to change login email"
                            value={adminProfileForm.current_password}
                            onChange={(e) => {
                              setAdminProfileForm((prev) => ({ ...prev, current_password: e.target.value }));
                              if (adminProfileErrors.current_password) setAdminProfileErrors({});
                            }}
                            error={adminProfileErrors.current_password || ''}
                            required
                          />
                          <small className="text-muted d-block mt-1" style={{ fontSize: '0.72rem' }}>
                            Enter current password to confirm changing your login email.
                          </small>
                        </div>
                      )}
                      <button
                        type="submit"
                        className="btn btn-sm btn-kpc-cobalt fw-semibold mt-1"
                        disabled={savingAdminProfile}
                      >
                        {savingAdminProfile ? 'Saving Profile...' : 'Save My Profile'}
                      </button>
                    </form>
                  </div>
                </div>
                <div className="col-lg-6">
                  <ChangePasswordCard />
                </div>
              </div>
            )}

            {/* Sub-tab 2: Company & Website Branding */}
            {auditSubTab === 'company' && companyForm && (
              <form ref={companyFormRef} noValidate onSubmit={handleSaveCompanySettings} className="kpc-card p-3 p-md-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                  <div>
                    <h5 className="fw-bold text-kpc-slate mb-0">
                      <i className="bi bi-building-gear text-kpc-cobalt me-2"></i>
                      Company &amp; Website Branding Settings
                    </h5>
                    <small className="text-muted">
                      Updates Navbar, Public Hero, Google Maps directions, Product WhatsApp CTA, and Public Catalogue Pricing Display live.
                    </small>
                  </div>
                  <button type="submit" className="btn btn-sm btn-kpc-cobalt fw-semibold px-3" disabled={savingCompany}>
                    <i className="bi bi-check2-circle me-1"></i>
                    {savingCompany ? 'Saving Branding...' : 'Save Company Branding'}
                  </button>
                </div>

                <div className="row g-3 small">
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Company Name</label>
                    <input
                      data-field="name"
                      type="text"
                      className={`form-control form-control-sm ${companyErrors.name ? 'is-invalid' : ''}`}
                      value={companyForm.name}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, name: e.target.value });
                        if (companyErrors.name) setCompanyErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={companyErrors.name} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Brand Tagline</label>
                    <input
                      data-field="tagline"
                      type="text"
                      className={`form-control form-control-sm ${companyErrors.tagline ? 'is-invalid' : ''}`}
                      value={companyForm.tagline}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, tagline: e.target.value });
                        if (companyErrors.tagline) setCompanyErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={companyErrors.tagline} />
                  </div>

                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Plant Address</label>
                    <input
                      data-field="address"
                      type="text"
                      className={`form-control form-control-sm ${companyErrors.address ? 'is-invalid' : ''}`}
                      value={companyForm.address}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, address: e.target.value });
                        if (companyErrors.address) setCompanyErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={companyErrors.address} />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label fw-semibold mb-1">Landline / Desk Phone</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      value={companyForm.phone_landline}
                      onChange={(e) => setCompanyForm({ ...companyForm, phone_landline: e.target.value })}
                    />
                  </div>
                  <div className="col-md-3 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Primary Mobile Phone</label>
                    <input
                      data-field="phone_mobile"
                      type="tel"
                      inputMode="numeric"
                      className={`form-control form-control-sm font-mono ${companyErrors.phone_mobile ? 'is-invalid' : ''}`}
                      placeholder="e.g. 8128884549"
                      value={companyForm.phone_mobile}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, phone_mobile: sanitizeMobileDigits(e.target.value) });
                        if (companyErrors.phone_mobile) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.phone_mobile} />
                  </div>

                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Official Email</label>
                    <input
                      data-field="email"
                      type="email"
                      className={`form-control form-control-sm ${companyErrors.email ? 'is-invalid' : ''}`}
                      value={companyForm.email}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, email: e.target.value });
                        if (companyErrors.email) setCompanyErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={companyErrors.email} />
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">WhatsApp Business Number (Digits + Country Code)</label>
                    <input
                      data-field="whatsapp_number"
                      type="text"
                      inputMode="numeric"
                      maxLength={15}
                      className={`form-control form-control-sm font-mono ${companyErrors.whatsapp_number ? 'is-invalid' : ''}`}
                      placeholder="e.g. 919979231737 (leave blank to hide)"
                      value={companyForm.whatsapp_number}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, whatsapp_number: e.target.value.replace(/\D/g, '').slice(0, 15) });
                        if (companyErrors.whatsapp_number) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.whatsapp_number} />
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Google Maps Plant URL</label>
                    <input
                      data-field="maps_url"
                      type="url"
                      className={`form-control form-control-sm ${companyErrors.maps_url ? 'is-invalid' : ''}`}
                      value={companyForm.maps_url}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, maps_url: e.target.value });
                        if (companyErrors.maps_url) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.maps_url} />
                  </div>

                  <div className="col-md-4">
                    <label className="form-label fw-semibold mb-1">Hero Location / GST Badge</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.hero_badge}
                      onChange={(e) => setCompanyForm({ ...companyForm, hero_badge: e.target.value })}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label fw-semibold mb-1">Public Hero Main Headline</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.hero_title}
                      onChange={(e) => setCompanyForm({ ...companyForm, hero_title: e.target.value })}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label fw-semibold mb-1">Public Catalogue Pricing Display</label>
                    <select
                      className="form-select form-select-sm"
                      value={companyForm.catalogue_price_mode}
                      onChange={(e) => setCompanyForm({ ...companyForm, catalogue_price_mode: e.target.value })}
                    >
                      <option value="CUSTOM_QUOTE">Custom B2B Quotation Only</option>
                      <option value="INDICATIVE_REF">Show Indicative Starting Reference Price</option>
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label fw-semibold mb-1">Public Hero Subtitle</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.hero_subtitle}
                      onChange={(e) => setCompanyForm({ ...companyForm, hero_subtitle: e.target.value })}
                    />
                  </div>
                </div>
              </form>
            )}

            {/* Sub-tab 3: GST, Taxation & Invoice Bank */}
            {auditSubTab === 'gst_bank' && companyForm && (
              <form ref={companyFormRef} noValidate onSubmit={handleSaveCompanySettings} className="kpc-card p-3 p-md-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                  <div>
                    <h5 className="fw-bold text-kpc-slate mb-0">
                      <i className="bi bi-bank text-kpc-cobalt me-2"></i>
                      GST, Taxation &amp; Official Invoice Bank Details
                    </h5>
                    <small className="text-muted">
                      Controls CA-grade CGST/SGST vs IGST billing rules, HSN 8480 defaults, quote validity, and printed A4 Invoice/Quote bank details.
                    </small>
                  </div>
                  <button type="submit" className="btn btn-sm btn-kpc-cobalt fw-semibold px-3" disabled={savingCompany}>
                    <i className="bi bi-check2-circle me-1"></i>
                    {savingCompany ? 'Saving GST & Bank...' : 'Save GST & Bank Details'}
                  </button>
                </div>

                <div className="row g-3 small">
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Plant GSTIN</label>
                    <input
                      data-field="gstin"
                      type="text"
                      maxLength={15}
                      className={`form-control form-control-sm font-mono ${companyErrors.gstin ? 'is-invalid' : ''}`}
                      value={companyForm.gstin}
                      onChange={(e) => {
                        const nextGstin = e.target.value.toUpperCase();
                        const stateMatch = nextGstin.match(/^(\d{2})/);
                        const matchedState = stateMatch
                          ? INDIAN_STATES.find((st) => st.code === stateMatch[1])
                          : null;
                        setCompanyForm({
                          ...companyForm,
                          gstin: nextGstin,
                          state_code: matchedState ? matchedState.code : companyForm.state_code,
                        });
                        if (companyErrors.gstin) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.gstin} />
                    <div className="text-muted mt-1" style={{ fontSize: '0.73rem' }}>
                      Registered State:{' '}
                      {(INDIAN_STATES.find((st) => st.code === companyForm.state_code)?.name) || 'Gujarat'}
                    </div>
                  </div>
                  <div className="col-md-3 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Default HSN Code</label>
                    <input
                      data-field="hsn_code"
                      type="text"
                      className={`form-control form-control-sm font-mono ${companyErrors.hsn_code ? 'is-invalid' : ''}`}
                      value={companyForm.hsn_code}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, hsn_code: e.target.value });
                        if (companyErrors.hsn_code) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.hsn_code} />
                  </div>
                  <div className="col-md-2 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">GST Rate (%)</label>
                    <input
                      data-field="gst_rate_percent"
                      type="number"
                      step="0.5"
                      className={`form-control form-control-sm font-mono ${companyErrors.gst_rate_percent ? 'is-invalid' : ''}`}
                      value={companyForm.gst_rate_percent}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, gst_rate_percent: e.target.value });
                        if (companyErrors.gst_rate_percent) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.gst_rate_percent} />
                  </div>
                  <div className="col-md-3 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Quote Validity (Days)</label>
                    <input
                      data-field="default_quote_validity_days"
                      type="number"
                      min="1"
                      className={`form-control form-control-sm font-mono ${companyErrors.default_quote_validity_days ? 'is-invalid' : ''}`}
                      value={companyForm.default_quote_validity_days}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, default_quote_validity_days: e.target.value });
                        if (companyErrors.default_quote_validity_days) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.default_quote_validity_days} />
                  </div>

                  <div className="col-md-6">
                    <label className="form-label fw-semibold mb-1">Default Payment Terms</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.default_payment_terms}
                      onChange={(e) => setCompanyForm({ ...companyForm, default_payment_terms: e.target.value })}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label fw-semibold mb-1">Account Holder Name</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.bank_account_holder}
                      onChange={(e) => setCompanyForm({ ...companyForm, bank_account_holder: e.target.value })}
                    />
                  </div>

                  <div className="col-md-4">
                    <label className="form-label fw-semibold mb-1">Bank Name</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.bank_name}
                      onChange={(e) => setCompanyForm({ ...companyForm, bank_name: e.target.value })}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label fw-semibold mb-1">Bank Branch</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={companyForm.bank_branch}
                      onChange={(e) => setCompanyForm({ ...companyForm, bank_branch: e.target.value })}
                    />
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">UPI ID</label>
                    <input
                      data-field="bank_upi_id"
                      type="text"
                      className={`form-control form-control-sm font-mono ${companyErrors.bank_upi_id ? 'is-invalid' : ''}`}
                      value={companyForm.bank_upi_id}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, bank_upi_id: e.target.value });
                        if (companyErrors.bank_upi_id) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.bank_upi_id} />
                  </div>

                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">Account Number</label>
                    <input
                      data-field="account_number"
                      type="text"
                      className={`form-control form-control-sm font-mono ${companyErrors.account_number ? 'is-invalid' : ''}`}
                      value={companyForm.account_number}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, account_number: e.target.value });
                        if (companyErrors.account_number) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.account_number} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label fw-semibold mb-1">IFSC Code</label>
                    <input
                      data-field="ifsc_code"
                      type="text"
                      className={`form-control form-control-sm font-mono ${companyErrors.ifsc_code ? 'is-invalid' : ''}`}
                      value={companyForm.ifsc_code}
                      onChange={(e) => {
                        setCompanyForm({ ...companyForm, ifsc_code: e.target.value.toUpperCase() });
                        if (companyErrors.ifsc_code) setCompanyErrors({});
                      }}
                    />
                    <FieldErrorBubble message={companyErrors.ifsc_code} />
                  </div>
                </div>
              </form>
            )}

            {/* Sub-tab 4: Owner WhatsApp Composer & Clean Message History */}
            {auditSubTab === 'whatsapp' && (
              <div className="d-grid gap-4">
                <div className="kpc-card p-3 p-md-4">
                  <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 border-bottom pb-2 mb-3">
                    <div>
                      <h5 className="fw-bold text-kpc-slate mb-0">
                        <i className="bi bi-whatsapp text-success me-2"></i>Send WhatsApp Message to Customer
                      </h5>
                      <small className="text-muted">
                        Enter a customer mobile number or pick a registered customer, review the message, and send directly on WhatsApp.
                      </small>
                    </div>
                  </div>

                  <form ref={waFormRef} noValidate onSubmit={handleSendDirectWhatsapp} className="d-grid gap-3">
                    <div className="row g-3 align-items-end">
                      <div className="col-md-6 kpc-field-wrap">
                        <label className="form-label fw-semibold small mb-1" htmlFor="kpcWaPhoneInput">
                          Customer Mobile Number <span className="text-danger">*</span>
                        </label>
                        <input
                          id="kpcWaPhoneInput"
                          data-field="waMobileInput"
                          type="tel"
                          inputMode="numeric"
                          className={`form-control font-mono ${waErrors.waMobileInput ? 'is-invalid' : ''}`}
                          placeholder="e.g. 8128884549"
                          value={waMobileInput}
                          onChange={(e) => {
                            setWaMobileInput(sanitizeMobileDigits(e.target.value));
                            if (waSelectedCustomerId) setWaSelectedCustomerId('');
                            if (waErrors.waMobileInput) setWaErrors({});
                          }}
                        />
                        <FieldErrorBubble message={waErrors.waMobileInput} />
                      </div>
                      <div className="col-md-6">
                        <label className="form-label fw-semibold small mb-1" htmlFor="kpcWaCustomerSelect">
                          Select Registered Customer (Optional)
                        </label>
                        <select
                          id="kpcWaCustomerSelect"
                          className="form-select"
                          value={waSelectedCustomerId}
                          onChange={(e) => handleSelectWaCustomer(e.target.value)}
                        >
                          <option value="">-- Choose Registered Customer --</option>
                          {usersList
                            .filter((u) => (u.role_name || u.role || '').toUpperCase() === 'CUSTOMER')
                            .map((c) => {
                              const rawDigits = String(c.phone || '').replace(/\D/g, '');
                              const display10 =
                                rawDigits.length === 12 && rawDigits.startsWith('91')
                                  ? rawDigits.slice(2)
                                  : rawDigits;
                              return (
                                <option key={c.id} value={c.id}>
                                  {c.full_name} {display10 ? `(+91 ${display10})` : '(No Phone Saved)'}
                                </option>
                              );
                            })}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                        <label className="form-label fw-semibold small mb-0" htmlFor="kpcWaMessageBox">
                          Official Predefined Message
                        </label>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          {waEditingMessage && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary py-0 px-2"
                                disabled={savingWaTemplate}
                                onClick={handleSaveWaDefaultTemplate}
                              >
                                <i className="bi bi-bookmark-check me-1"></i>
                                {savingWaTemplate ? 'Saving...' : 'Save as Default Message'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary py-0 px-2"
                                onClick={handleResetWaDefaultTemplate}
                              >
                                <i className="bi bi-arrow-counterclockwise me-1"></i>Reset
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className={`btn btn-sm py-0 px-2 fw-semibold ${
                              waEditingMessage ? 'btn-dark' : 'btn-outline-dark'
                            }`}
                            onClick={() => setWaEditingMessage((prev) => !prev)}
                          >
                            <i className={`bi ${waEditingMessage ? 'bi-lock-fill' : 'bi-pencil-square'} me-1`}></i>
                            {waEditingMessage ? 'Done Editing' : 'Edit Message'}
                          </button>
                        </div>
                      </div>
                      <div className="kpc-field-wrap">
                        <textarea
                          id="kpcWaMessageBox"
                          data-field="waMessageDraft"
                          rows={4}
                          readOnly={!waEditingMessage}
                          className={`form-control small ${
                            waEditingMessage ? 'bg-white border-primary' : 'bg-light text-dark'
                          } ${waErrors.waMessageDraft ? 'is-invalid' : ''}`}
                          value={waMessageDraft}
                          onChange={(e) => {
                            setWaMessageDraft(e.target.value);
                            if (waErrors.waMessageDraft) setWaErrors({});
                          }}
                        />
                        <FieldErrorBubble message={waErrors.waMessageDraft} />
                      </div>
                      <div className="d-flex justify-content-between align-items-center mt-1">
                        <small className="text-muted">
                          {waEditingMessage
                            ? 'Editing unlocked — customize wording for this message or click "Save as Default Message".'
                            : 'Predefined message locked to avoid accidental edits. Click "Edit Message" to customize.'}
                        </small>
                        <small className="text-muted font-mono">{waMessageDraft.length} chars</small>
                      </div>
                    </div>

                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-1">
                      <button
                        type="submit"
                        className="btn btn-success fw-semibold px-4"
                        disabled={sendingWaDirect}
                      >
                        <i className="bi bi-whatsapp me-2"></i>
                        {sendingWaDirect ? 'Sending...' : 'Send'}
                      </button>
                      {waMessageDraft !== waDefaultTemplate && !waEditingMessage && (
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-muted text-decoration-none p-0"
                          onClick={() => setWaMessageDraft(waDefaultTemplate)}
                        >
                          Revert to saved default message
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                {/* 100% Full-Width Clean WhatsApp Message History */}
                <div className="kpc-card p-3 p-md-4">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                    <h5 className="fw-bold text-kpc-slate mb-0">
                      <i className="bi bi-whatsapp text-success me-2"></i>
                      WhatsApp Message History ({whatsappLogs.length})
                    </h5>
                    <div className="d-flex align-items-center gap-2">
                      {whatsappLogs.some(
                        (w) => w.event_type === 'SYSTEM_TEST' || w.customer_name === 'Test Recipient'
                      ) && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger py-1 px-2"
                          disabled={clearingWaTests}
                          onClick={handleClearTestWhatsappLogs}
                        >
                          <i className="bi bi-trash me-1"></i>
                          {clearingWaTests ? 'Clearing...' : 'Clear Test Logs'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="table-responsive">
                    <table className="table table-sm table-hover align-middle small mb-0">
                      <thead className="table-light">
                        <tr>
                          <th style={{ minWidth: '150px' }}>Customer</th>
                          <th style={{ minWidth: '140px' }}>Message Type</th>
                          <th style={{ minWidth: '280px' }}>Message Preview</th>
                          <th style={{ minWidth: '130px' }}>Status</th>
                          <th style={{ minWidth: '145px' }}>Time</th>
                          <th style={{ minWidth: '190px' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {whatsappLogs.length === 0 ? (
                          <tr>
                            <td colSpan="6" className="text-center text-muted py-4">
                              No WhatsApp messages sent yet. Enter a customer mobile number above and click &quot;Send&quot;.
                            </td>
                          </tr>
                        ) : (
                          whatsappLogs.map((w) => {
                            const statusMeta = WA_STATUS_META[w.status] || {
                              label: w.status || 'Ready to Send',
                              badgeClass: 'bg-light text-dark border',
                            };
                            const eventLabel = WA_EVENT_LABELS[w.event_type] || 'Customer Update';
                            return (
                              <tr key={w.id}>
                                <td>
                                  <div className="fw-semibold text-kpc-slate">
                                    {w.customer_name === 'Test Recipient' ? 'Customer Check' : w.customer_name}
                                  </div>
                                  <small className="text-muted font-mono">
                                    {w.customer_phone ? `+${w.customer_phone}` : 'Contact Picker'}
                                  </small>
                                </td>
                                <td>
                                  <span className="badge bg-light text-kpc-slate border fw-semibold">
                                    {eventLabel}
                                  </span>
                                </td>
                                <td>
                                  <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                                    {w.message_preview}
                                  </div>
                                  {w.error_detail && (
                                    <small className="text-danger d-block" style={{ fontSize: '0.72rem' }}>
                                      {w.error_detail}
                                    </small>
                                  )}
                                </td>
                                <td>
                                  <span className={`badge ${statusMeta.badgeClass}`} style={{ fontSize: '0.72rem' }}>
                                    {statusMeta.label}
                                  </span>
                                </td>
                                <td className="text-muted font-mono text-nowrap" style={{ fontSize: '0.75rem' }}>
                                  {w.created_at ? new Date(w.created_at).toLocaleString('en-IN') : ''}
                                </td>
                                <td className="text-nowrap">
                                  <div className="d-flex align-items-center gap-2">
                                    {w.wa_url && (
                                      <a
                                        href={w.wa_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={() => handleOpenHistoryWhatsapp(w)}
                                        className="btn btn-sm btn-success fw-semibold text-nowrap px-3"
                                      >
                                        <i className="bi bi-whatsapp me-1"></i>Send WhatsApp
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-danger"
                                      title="Delete log row"
                                      aria-label={`Delete WhatsApp log ${w.id}`}
                                      onClick={() => handleDeleteWhatsappRow(w.id)}
                                    >
                                      <i className="bi bi-trash"></i>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Sub-tab 5: Activity Log & Data Backup */}
            {auditSubTab === 'audit_backups' && (
              <div className="d-grid gap-4">
                <div className="kpc-card p-3 p-md-4">
                  <div className="row g-3 align-items-start">
                    <div className="col-lg-5">
                      <div className="d-flex justify-content-between align-items-center mb-3">
                        <h6 className="fw-bold text-kpc-slate mb-0">
                          <i className="bi bi-hdd-stack text-kpc-cobalt me-2"></i>
                          Business Data Backup
                        </h6>
                        <button className="btn btn-sm btn-kpc-amber fw-semibold" onClick={handleTriggerBackup}>
                          <i className="bi bi-download me-1"></i>Download Business Backup
                        </button>
                      </div>
                      <div className="small border-bottom py-1 d-flex justify-content-between gap-2">
                        <strong>Plant GSTIN:</strong>
                        <span className="font-mono">{companyInfo?.gstin || '24AAEFK7650C1ZM'}</span>
                      </div>
                      {sysInfo.settings
                        .filter(
                          (s) =>
                            !s.key.toLowerCase().includes('ai') &&
                            !s.key.toLowerCase().includes('schema') &&
                            s.key !== 'db_schema_version'
                        )
                        .map((s) => (
                          <div key={s.key} className="small border-bottom py-1">
                            <strong>{SETTING_DISPLAY_LABELS[s.key] || s.key}:</strong>{' '}
                            <span className="text-muted">{formatSettingDisplay(s)}</span>
                          </div>
                        ))}
                    </div>
                    <div className="col-lg-7">
                      <h6 className="fw-bold text-kpc-slate small mb-2">Saved Backups ({sysInfo.backups.length})</h6>
                      {sysInfo.backups.length === 0 ? (
                        <div className="p-3 bg-light border rounded small text-muted text-center">
                          No backups created yet. Click &ldquo;Download Business Backup&rdquo; to save a full copy of your business records.
                        </div>
                      ) : (
                        <div className="border rounded bg-white p-2" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                          {sysInfo.backups.map((b) => (
                            <div key={b.id} className="d-flex justify-content-between align-items-center small border-bottom py-1 px-1 gap-2">
                              <div>
                                <div className="fw-semibold text-kpc-slate">{b.backup_name}</div>
                                {b.created_at && (
                                  <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                    Saved {formatActivityTimestamp(b.created_at)}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-kpc-cobalt py-1 px-2 text-nowrap"
                                onClick={() => handleDownloadBackup(b)}
                              >
                                <i className="bi bi-download me-1"></i>Download
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="kpc-card p-3 p-md-4">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
                    <h6 className="fw-bold text-kpc-slate mb-0">
                      <i className="bi bi-journal-check text-kpc-cobalt me-2"></i>
                      Workshop Activity Log ({filteredAuditLogs.length})
                    </h6>
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      <div className="btn-group btn-group-sm" role="group" aria-label="Activity log filter">
                        {[
                          { key: 'ALL', label: 'All' },
                          { key: 'AUTH', label: 'Logins & Accounts' },
                          { key: 'ORDERS', label: 'Orders & Quotes' },
                          { key: 'CATALOGUE', label: 'Catalogue & Settings' },
                        ].map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            className={`btn ${auditFilter === f.key ? 'btn-kpc-slate' : 'btn-outline-secondary'}`}
                            onClick={() => setAuditFilter(f.key)}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="search"
                        className="form-control form-control-sm"
                        style={{ width: '210px' }}
                        placeholder="Search activity or person..."
                        value={auditSearch}
                        onChange={(e) => setAuditSearch(e.target.value)}
                      />
                    </div>
                  </div>
                  <div style={{ maxHeight: '460px', overflowY: 'auto' }} className="table-responsive">
                    <table className="table table-sm table-hover align-middle small mb-0">
                      <thead className="table-light">
                        <tr>
                          <th>Activity</th>
                          <th>Person</th>
                          <th>Role</th>
                          <th>Details</th>
                          <th>Date &amp; Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAuditLogs.length === 0 ? (
                          <tr>
                            <td colSpan="5" className="text-center text-muted py-4">
                              No activity records match this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredAuditLogs.map((l) => {
                            const matchedUser = usersList.find(
                              (u) => (u.email || '').toLowerCase() === (l.actor_email || '').toLowerCase()
                            );
                            const personName = matchedUser
                              ? cleanUserDisplayName(matchedUser.full_name)
                              : l.actor_email;
                            const roleLabel = ROLE_DISPLAY_LABELS[l.actor_role] || 'User';
                            const roleBadgeCls =
                              l.actor_role === 'ADMIN'
                                ? 'bg-kpc-slate'
                                : l.actor_role === 'EMPLOYEE'
                                ? 'bg-kpc-cobalt'
                                : 'bg-secondary';
                            return (
                              <tr key={l.id}>
                                <td className="fw-semibold text-kpc-slate">
                                  {formatActivityAction(l.action)}
                                </td>
                                <td>
                                  <div className="fw-semibold">{personName}</div>
                                  {matchedUser && (
                                    <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                      {l.actor_email}
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <span className={`badge ${roleBadgeCls}`}>{roleLabel}</span>
                                </td>
                                <td className="text-muted">{formatActivityDetails(l)}</td>
                                <td className="text-muted text-nowrap">
                                  {formatActivityTimestamp(l.created_at)}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Centralized Media & Image Hub */}
      {tab === 'media' && (
        <AdminMediaHub
          mediaAssets={mediaAssets}
          products={products}
          companyInfo={companyInfo}
          onRefresh={() => loadAll(true)}
          onFeedback={setFeedback}
          onUploadCompanyMedia={handleUploadCompanyMedia}
          onDeleteCompanyMedia={handleDeleteCompanyMedia}
          onUploadProductPhotos={handleUploadProductPhotos}
          onSetPrimaryPhoto={handleSetPrimaryPhoto}
          onDeleteProductPhoto={handleDeleteProductPhoto}
          onEditProduct={(prod) => openEditProductModal(prod)}
          onOpenAddCategory={() => {
            handleSelectTab('catalogue');
            setCatManagerOpen(true);
          }}
          onOpenAddProduct={() => {
            handleSelectTab('catalogue');
            openAddProductModal();
          }}
        />
      )}

      {/* 8. Team & User Provisioning */}
      {tab === 'users' && (
        <div className="row g-4">
          <div className="col-lg-4 d-grid gap-3 align-content-start">
            <div className="kpc-card p-3">
              <h6 className="fw-bold text-kpc-slate mb-3">
                <i className="bi bi-person-plus-fill text-kpc-cobalt me-2"></i>Create Workshop Employee
              </h6>
              <form ref={empFormRef} noValidate onSubmit={handleCreateEmployee} className="d-grid gap-2">
                <div className="kpc-field-wrap">
                  <label className="form-label small fw-semibold mb-1">Full Name</label>
                  <input
                    data-field="full_name"
                    type="text"
                    className={`form-control form-control-sm ${empErrors.full_name ? 'is-invalid' : ''}`}
                    value={newEmployee.full_name}
                    onChange={(e) => {
                      setNewEmployee({ ...newEmployee, full_name: e.target.value });
                      if (empErrors.full_name) setEmpErrors({});
                    }}
                    placeholder="e.g. Mahesh Panchal"
                    required
                  />
                  <FieldErrorBubble message={empErrors.full_name} />
                </div>
                <div className="kpc-field-wrap">
                  <label className="form-label small fw-semibold mb-1">Work Email</label>
                  <input
                    data-field="email"
                    type="email"
                    className={`form-control form-control-sm ${empErrors.email ? 'is-invalid' : ''}`}
                    value={newEmployee.email}
                    onChange={(e) => {
                      setNewEmployee({ ...newEmployee, email: e.target.value });
                      if (empErrors.email) setEmpErrors({});
                    }}
                    placeholder="engineer@khodelpattern.com"
                    required
                  />
                  <FieldErrorBubble message={empErrors.email} />
                </div>
                <div className="kpc-field-wrap">
                  <label className="form-label small fw-semibold mb-1">Phone</label>
                  <input
                    data-field="phone"
                    type="tel"
                    inputMode="numeric"
                    className={`form-control form-control-sm font-mono ${empErrors.phone ? 'is-invalid' : ''}`}
                    value={newEmployee.phone}
                    onChange={(e) => {
                      setNewEmployee({ ...newEmployee, phone: sanitizeMobileDigits(e.target.value) });
                      if (empErrors.phone) setEmpErrors({});
                    }}
                    placeholder="e.g. 8128884549"
                  />
                  <FieldErrorBubble message={empErrors.phone} />
                </div>
                <div className="kpc-field-wrap">
                  <label className="form-label small fw-semibold mb-1">Department / Shop Bay</label>
                  <select
                    data-field="department"
                    className={`form-select form-select-sm ${empErrors.department ? 'is-invalid' : ''}`}
                    value={newEmployee.department}
                    onChange={(e) => {
                      setNewEmployee({ ...newEmployee, department: e.target.value });
                      if (empErrors.department) setEmpErrors({});
                    }}
                  >
                    <option value="CNC Metallic Pattern Shop">CNC Metallic Pattern Shop</option>
                    <option value="Burma Teak & Wood Pattern Shop">Burma Teak &amp; Wood Pattern Shop</option>
                    <option value="CMM Metrology & QC">CMM Metrology &amp; QC</option>
                    <option value="Core Box & Assembly Bay">Core Box &amp; Assembly Bay</option>
                  </select>
                  <FieldErrorBubble message={empErrors.department} />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Temporary Password (min 6 chars)</label>
                  <PasswordInput
                    dataField="password"
                    className={`form-control form-control-sm ${empErrors.password ? 'is-invalid' : ''}`}
                    value={newEmployee.password}
                    onChange={(e) => {
                      setNewEmployee({ ...newEmployee, password: e.target.value });
                      if (empErrors.password) setEmpErrors({});
                    }}
                    placeholder="Min 6 chars"
                    autoComplete="new-password"
                    error={empErrors.password || ''}
                    minLength={6}
                    required
                  />
                </div>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt mt-2">
                  <i className="bi bi-check2-circle me-1"></i>Create Employee Account
                </button>
              </form>
            </div>
          </div>
          <div className="col-lg-8">
            <div className="kpc-card p-3">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <h6 className="fw-bold text-kpc-slate mb-0">
                  Registered Accounts &amp; Staff Directory ({usersList.length})
                </h6>
                <div className="btn-group btn-group-sm" role="group" aria-label="Filter users by role">
                  {[
                    ['ALL', `All (${usersList.length})`],
                    ['CUSTOMER', `Customers (${usersList.filter((u) => u.role_name === 'CUSTOMER').length})`],
                    ['EMPLOYEE', `Employees (${usersList.filter((u) => u.role_name === 'EMPLOYEE').length})`],
                  ].map(([roleKey, label]) => (
                    <button
                      key={roleKey}
                      type="button"
                      className={`btn ${userRoleFilter === roleKey ? 'btn-kpc-slate' : 'btn-outline-secondary'}`}
                      onClick={() => setUserRoleFilter(roleKey)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="alert alert-light border small py-2 mb-3 text-muted">
                <i className="bi bi-shield-lock-fill text-kpc-slate me-1"></i>
                <strong>Privacy Lock:</strong> Customer &amp; Employee personal details (Name, Phone, Email, Address, GSTIN) can only be edited by the account holder themselves. Administration manages Staff Creation, Access Activation, Password Resets, and Account Removal only.
              </div>
              <div className="table-responsive">
                <table className="table table-sm align-middle small mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Department / Company</th>
                      <th>Status</th>
                      <th className="text-end">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersList
                      .filter((u) => userRoleFilter === 'ALL' || u.role_name === userRoleFilter)
                      .map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="fw-bold">{u.full_name}</div>
                          <div className="text-muted font-mono" style={{ fontSize: '0.75rem' }}>{u.email}</div>
                        </td>
                        <td>
                          <span className={`badge font-mono ${u.role_name === 'ADMIN' ? 'bg-kpc-slate' : u.role_name === 'EMPLOYEE' ? 'bg-kpc-cobalt' : 'bg-secondary'}`}>
                            {u.role_name}
                          </span>
                        </td>
                        <td>
                          {u.company_name ? (
                            <span>{u.company_name}</span>
                          ) : (
                            <span>{u.department || 'Staff'}</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge font-mono ${u.status === 'ACTIVE' ? 'bg-success' : 'bg-danger'}`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex flex-wrap gap-1 justify-content-end">
                            <button
                              type="button"
                              className="btn btn-sm py-0 btn-outline-kpc-cobalt"
                              onClick={() => {
                                setResetPwdModalUser(u);
                                setResetPwdValue('');
                              }}
                            >
                              Reset Password
                            </button>
                            {u.id !== user.id ? (
                              <>
                                <button
                                  type="button"
                                  className={`btn btn-sm py-0 ${u.status === 'ACTIVE' ? 'btn-outline-warning' : 'btn-outline-success'}`}
                                  onClick={() => handleToggleUserStatus(u)}
                                >
                                  {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm py-0 btn-outline-danger"
                                  onClick={() => handleDeleteUser(u)}
                                  title="Permanently remove user account"
                                >
                                  <i className="bi bi-trash me-1"></i>Remove
                                </button>
                              </>
                            ) : (
                              <span className="badge bg-light text-muted border font-mono align-self-center">Owner</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Reset User Password Modal */}
      {resetPwdModalUser && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form ref={resetPwdFormRef} noValidate onSubmit={handleResetUserPassword} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-key me-2"></i>Reset Password — {resetPwdModalUser.full_name}
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => { setResetPwdModalUser(null); setResetPwdErrors({}); }}></button>
              </div>
              <div className="modal-body">
                <div className="small text-muted mb-2 font-mono">{resetPwdModalUser.email}</div>
                <label className="form-label small fw-semibold">New Password (min 6 chars)</label>
                <PasswordInput
                  dataField="resetPwdValue"
                  className={`form-control ${resetPwdErrors.resetPwdValue ? 'is-invalid' : ''}`}
                  value={resetPwdValue}
                  onChange={(e) => {
                    setResetPwdValue(e.target.value);
                    if (resetPwdErrors.resetPwdValue) setResetPwdErrors({});
                  }}
                  placeholder="Enter new password"
                  minLength={6}
                  autoComplete="new-password"
                  error={resetPwdErrors.resetPwdValue || ''}
                  required
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setResetPwdModalUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt">
                  Save New Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generate OR Revise Quotation Modal */}
      {(quoteModalRfq || reviseQuote) && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.7)', zIndex: 1080 }}>
          <div className="modal-dialog modal-lg modal-dialog-centered">
            <form noValidate onSubmit={handleSendOrReviseQuotation} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  {reviseQuote
                    ? `Revise & Resend Quotation — ${reviseQuote.quote_number}`
                    : `Send Itemised Quotation — ${quoteModalRfq.rfq_number}`}
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => {
                    setQuoteModalRfq(null);
                    setReviseQuote(null);
                  }}
                ></button>
              </div>
              <div className="modal-body" style={{ maxHeight: '78vh', overflowY: 'auto' }}>
                {reviseQuote?.customer_feedback && (
                  <div className="alert alert-warning py-2 small">
                    <strong>Customer Negotiation Request:</strong> {reviseQuote.customer_feedback}{' '}
                    {reviseQuote.target_price_inr && (
                      <span className="font-mono fw-bold">(Target: {formatINR(reviseQuote.target_price_inr)})</span>
                    )}
                  </div>
                )}

                {/* Collapsible Foundry Engineering Material & Machining Cost Helper */}
                <div className="border rounded mb-3 bg-light">
                  <button
                    type="button"
                    className="btn btn-sm w-100 d-flex justify-content-between align-items-center fw-bold text-kpc-slate px-3 py-2"
                    onClick={() => setCalcOpen((o) => !o)}
                  >
                    <span>
                      <i className="bi bi-calculator me-2 text-kpc-cobalt"></i>
                      Foundry Material &amp; Machining Cost Helper (CFT / Billet Weight / Shrinkage)
                    </span>
                    <i className={`bi ${calcOpen ? 'bi-chevron-up' : 'bi-chevron-down'}`}></i>
                  </button>
                  {calcOpen && (() => {
                    const prof = inferMaterialProfile(calcParams.material);
                    const L = Math.max(0, Number(calcParams.length_mm || 0));
                    const W = Math.max(0, Number(calcParams.width_mm || 0));
                    const H = Math.max(0, Number(calcParams.height_mm || 0));
                    const qtyN = Math.max(1, Number(calcParams.qty || 1));
                    const allowFactor = 1 + Math.max(0, Number(calcParams.allowancePct || 0)) / 100;
                    const shrinkFactor = 1 + Math.max(0, Number(calcParams.shrinkagePct || 0)) / 100;
                    const volCm3 = (L * W * H) / 1000;
                    const rawCft = (L * W * H) / 28316846.6;
                    const billedCft = rawCft * allowFactor;
                    const rawWeightKg = (volCm3 * prof.density) / 1000;
                    const billedWeightKg = rawWeightKg * allowFactor;
                    const matUnitCost =
                      prof.mode === 'WOOD'
                        ? Math.round(billedCft * Number(calcParams.materialRate || 0))
                        : Math.round(billedWeightKg * Number(calcParams.materialRate || 0));
                    const machiningCost = Math.round(
                      Number(calcParams.machiningHours || 0) * Number(calcParams.hourlyRate || 0)
                    );
                    const coreCost = Math.round(Number(calcParams.coreBoxCost || 0));
                    const coatCost = Math.round(Number(calcParams.coatingQcCost || 0));
                    const adjDimsStr = `${(L * shrinkFactor).toFixed(1)} x ${(W * shrinkFactor).toFixed(1)} x ${(H * shrinkFactor).toFixed(1)} mm`;

                    const applyBreakdownToQuote = () => {
                      const nextItems = [
                        {
                          description: `Pattern Fabrication (${calcParams.material}, ${adjDimsStr} incl. +${calcParams.shrinkagePct}% shrinkage)`,
                          hsn_code: '8480',
                          quantity: qtyN,
                          unit: 'Set',
                          unit_price_inr: Math.max(0, matUnitCost + machiningCost),
                        },
                      ];
                      if (coreCost > 0) {
                        nextItems.push({
                          description: 'Core Box Tooling, Venting & Dowel Assembly',
                          hsn_code: '8480',
                          quantity: qtyN,
                          unit: 'Set',
                          unit_price_inr: coreCost,
                        });
                      }
                      if (coatCost > 0) {
                        nextItems.push({
                          description: 'Pattern Enamel Coating & CMM Dimensional Inspection',
                          hsn_code: '8480',
                          quantity: 1,
                          unit: 'Lot',
                          unit_price_inr: coatCost,
                        });
                      }
                      setQuoteItems(nextItems);
                    };

                    return (
                      <div className="p-3 border-top bg-white">
                        <div className="row g-2 mb-2">
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">Material Grade</label>
                            <select
                              className="form-select form-select-sm"
                              value={calcParams.material}
                              onChange={(e) => {
                                const np = inferMaterialProfile(e.target.value);
                                setCalcParams({
                                  ...calcParams,
                                  material: e.target.value,
                                  materialRate: np.defaultRate,
                                  shrinkagePct: np.defaultShrink,
                                  allowancePct: np.mode === 'WOOD' ? 20 : 12,
                                });
                              }}
                            >
                              <option value="Seasoned Burma Teak">Seasoned Burma Teak (CFT)</option>
                              <option value="Pine Wood">Pine Wood (CFT)</option>
                              <option value="Aluminium 6061">Aluminium 6061 (2.70 g/cm³)</option>
                              <option value="Cast Iron">Cast Iron / SG Iron (7.20 g/cm³)</option>
                            </select>
                          </div>
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">L x W x H (mm)</label>
                            <div className="input-group input-group-sm">
                              <input
                                type="number"
                                className="form-control font-mono"
                                value={calcParams.length_mm}
                                onChange={(e) => setCalcParams({ ...calcParams, length_mm: e.target.value })}
                              />
                              <input
                                type="number"
                                className="form-control font-mono"
                                value={calcParams.width_mm}
                                onChange={(e) => setCalcParams({ ...calcParams, width_mm: e.target.value })}
                              />
                              <input
                                type="number"
                                className="form-control font-mono"
                                value={calcParams.height_mm}
                                onChange={(e) => setCalcParams({ ...calcParams, height_mm: e.target.value })}
                              />
                            </div>
                          </div>
                          <div className="col-md-2 col-4">
                            <label className="form-label small mb-0">Shrinkage %</label>
                            <input
                              type="number"
                              step="0.1"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.shrinkagePct}
                              onChange={(e) => setCalcParams({ ...calcParams, shrinkagePct: e.target.value })}
                            />
                          </div>
                          <div className="col-md-2 col-4">
                            <label className="form-label small mb-0">Allowance %</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.allowancePct}
                              onChange={(e) => setCalcParams({ ...calcParams, allowancePct: e.target.value })}
                            />
                          </div>
                          <div className="col-md-2 col-4">
                            <label className="form-label small mb-0">Rate (₹/{prof.unit})</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.materialRate}
                              onChange={(e) => setCalcParams({ ...calcParams, materialRate: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="row g-2 mb-2">
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">CNC / Patternmaker Hrs</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.machiningHours}
                              onChange={(e) => setCalcParams({ ...calcParams, machiningHours: e.target.value })}
                            />
                          </div>
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">Hourly Rate (₹/Hr)</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.hourlyRate}
                              onChange={(e) => setCalcParams({ ...calcParams, hourlyRate: e.target.value })}
                            />
                          </div>
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">Core Box Tooling (₹)</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.coreBoxCost}
                              onChange={(e) => setCalcParams({ ...calcParams, coreBoxCost: e.target.value })}
                            />
                          </div>
                          <div className="col-md-3 col-6">
                            <label className="form-label small mb-0">Coating &amp; CMM QC (₹)</label>
                            <input
                              type="number"
                              className="form-control form-control-sm font-mono"
                              value={calcParams.coatingQcCost}
                              onChange={(e) => setCalcParams({ ...calcParams, coatingQcCost: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="p-2 rounded bg-light border d-flex flex-wrap justify-content-between align-items-center gap-2 small font-mono">
                          <div>
                            Vol: <strong>{billedCft.toFixed(3)} CFT</strong> (incl. +{calcParams.allowancePct}%) |{' '}
                            Billet Wt: <strong>{billedWeightKg.toFixed(1)} Kg</strong> |{' '}
                            Master Dims (+{calcParams.shrinkagePct}%): <strong>{adjDimsStr}</strong>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-kpc-amber fw-semibold"
                            onClick={applyBreakdownToQuote}
                          >
                            Apply Breakdown to Quotation Items ({formatINR(matUnitCost + machiningCost + coreCost + coatCost)})
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                {quoteItems.map((it, idx) => (
                  <div key={idx} className="row g-2 mb-2">
                    <div className="col-md-6">
                      <label className="form-label small">Item Description</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={it.description}
                        onChange={(e) => {
                          const copy = [...quoteItems];
                          copy[idx].description = e.target.value;
                          setQuoteItems(copy);
                        }}
                        required
                      />
                    </div>
                    <div className="col-md-2">
                      <label className="form-label small">Qty</label>
                      <input
                        type="number"
                        className="form-control form-control-sm font-mono"
                        value={it.quantity}
                        onChange={(e) => {
                          const copy = [...quoteItems];
                          copy[idx].quantity = e.target.value;
                          setQuoteItems(copy);
                        }}
                        required
                      />
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small">Unit Price (INR excl. GST)</label>
                      <input
                        type="number"
                        className="form-control form-control-sm font-mono"
                        value={it.unit_price_inr}
                        onChange={(e) => {
                          const copy = [...quoteItems];
                          copy[idx].unit_price_inr = e.target.value;
                          setQuoteItems(copy);
                        }}
                        required
                      />
                    </div>
                  </div>
                ))}
                <div className="row g-2 mt-2">
                  <div className="col-md-4">
                    <label className="form-label small">Lead Time (Days)</label>
                    <input
                      type="number"
                      className="form-control form-control-sm font-mono"
                      value={quoteLeadDays}
                      onChange={(e) => setQuoteLeadDays(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small">Buyer GSTIN (Optional)</label>
                    <input
                      type="text"
                      className={`form-control form-control-sm font-mono ${
                        quoteBuyerGstin && !isValidGSTIN(quoteBuyerGstin) ? 'is-invalid' : ''
                      }`}
                      placeholder="e.g. 27ABCDE1234F1Z5"
                      value={quoteBuyerGstin}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        const pos = resolvePlaceOfSupplyClient(val, quotePosCode, quotePosState);
                        setQuoteBuyerGstin(val);
                        setQuotePosCode(pos.code);
                        setQuotePosState(pos.name);
                      }}
                    />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small">Place of Supply (State)</label>
                    <select
                      className="form-select form-select-sm"
                      value={quotePosCode}
                      onChange={(e) => {
                        const st = INDIAN_STATES.find((s) => s.code === e.target.value) || {
                          code: '24',
                          name: 'Gujarat',
                        };
                        setQuotePosCode(st.code);
                        setQuotePosState(st.name);
                      }}
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code} — {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-12">
                    <label className="form-label small">Remarks / Terms</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={quoteRemarks}
                      onChange={(e) => setQuoteRemarks(e.target.value)}
                    />
                  </div>
                  <div className="col-12">
                    {(() => {
                      const sub = quoteItems.reduce(
                        (sum, it) => sum + Number(it.quantity || 0) * Number(it.unit_price_inr || 0),
                        0
                      );
                      const gst = computeGstSplit(sub, quotePosCode);
                      return (
                        <div className="p-2 bg-light border rounded small font-mono d-flex flex-wrap justify-content-between gap-2">
                          <span>Subtotal: <strong>{formatINR(sub)}</strong></span>
                          <span>
                            {gst.tax_type === 'INTER_STATE_IGST'
                              ? `IGST 18% (${gst.place_of_supply_state}): ${formatINR(gst.igst_inr)}`
                              : `CGST 9% (${formatINR(gst.cgst_inr)}) + SGST 9% (${formatINR(gst.sgst_inr)})`}
                          </span>
                          <span className="text-kpc-navy fw-bold">Total: {formatINR(gst.total_inr)}</span>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => {
                    setQuoteModalRfq(null);
                    setReviseQuote(null);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt">
                  {reviseQuote ? 'Send Revised Quotation (+18% GST)' : 'Send Quotation Live (+18% GST)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unified Add / Edit Pattern & Direct Photo Upload Modal */}
      {productModalOpen && (() => {
        const liveEditingProd = productFormMode === 'EDIT' && editingProdId
          ? products.find((x) => x.id === editingProdId)
          : null;
        const existingImages = liveEditingProd?.images || [];
        const allChips = Array.from(new Set([...STANDARD_MATERIAL_CHIPS, ...productForm.supported_list]));
        return (
          <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
            <div className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
              <form noValidate onSubmit={handleSaveProductForm} className="modal-content">
                <div className="modal-header bg-kpc-slate text-white">
                  <h5 className="modal-title fw-bold mb-0">
                    <i className="bi bi-box-seam text-warning me-2"></i>
                    {productFormMode === 'ADD'
                      ? 'Add New Pattern to Catalogue'
                      : `Edit Pattern & Photos — ${productForm.sku}`}
                  </h5>
                  <button type="button" className="btn-close btn-close-white" onClick={closeProductModal}></button>
                </div>
                <div className="modal-body d-grid gap-3">
                  <div className="row g-3">
                    <div className="col-md-4">
                      <label className="form-label small fw-semibold mb-1">Category *</label>
                      <select
                        className="form-select form-select-sm"
                        value={productForm.category_id}
                        onChange={(e) => handleProductCategoryChange(e.target.value)}
                        required
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      {productFormMode === 'ADD' && (
                        <small className="text-muted">Auto-syncs SKU prefix, material &amp; accuracy presets.</small>
                      )}
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small fw-semibold mb-1">SKU Code *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. KPC-WD-104"
                        value={productForm.sku}
                        readOnly={productFormMode === 'EDIT'}
                        onChange={(e) => {
                          setSkuManuallyEdited(true);
                          setProductForm({ ...productForm, sku: e.target.value.toUpperCase() });
                        }}
                        required
                      />
                    </div>
                    <div className="col-md-5">
                      <label className="form-label small fw-semibold mb-1">Pattern Title *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. Heavy Gate Valve Split Pattern"
                        value={productForm.name}
                        onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  <div className="row g-3">
                    <div className="col-md-4">
                      <label className="form-label small fw-semibold mb-1">Pattern Type *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. 2-Piece Split Wooden Pattern"
                        value={productForm.pattern_type}
                        onChange={(e) => setProductForm({ ...productForm, pattern_type: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-semibold mb-1">Primary Material *</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. Seasoned Burma Teak Wood"
                        value={productForm.material}
                        onChange={(e) => setProductForm({ ...productForm, material: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-4">
                      <label className="form-label small fw-semibold mb-1">Accuracy / Tolerance</label>
                      <input
                        type="text"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. IS 1513 Grade-A (±0.25 mm)"
                        value={productForm.tolerance_grade}
                        onChange={(e) => setProductForm({ ...productForm, tolerance_grade: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="row g-3">
                    <div className="col-md-6">
                      <label className="form-label small fw-semibold mb-1">Standard Dimensions (L &times; W &times; H mm)</label>
                      <div className="row g-2">
                        <div className="col-4">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="form-control form-control-sm font-mono"
                            placeholder="Length (mm)"
                            aria-label="Length in mm"
                            value={productForm.dim_l}
                            onChange={(e) => setProductForm({ ...productForm, dim_l: e.target.value })}
                          />
                        </div>
                        <div className="col-4">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="form-control form-control-sm font-mono"
                            placeholder="Width (mm)"
                            aria-label="Width in mm"
                            value={productForm.dim_w}
                            onChange={(e) => setProductForm({ ...productForm, dim_w: e.target.value })}
                          />
                        </div>
                        <div className="col-4">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="form-control form-control-sm font-mono"
                            placeholder="Height (mm)"
                            aria-label="Height in mm"
                            value={productForm.dim_h}
                            onChange={(e) => setProductForm({ ...productForm, dim_h: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small fw-semibold mb-1">Indicative Base Price (₹) *</label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 32500"
                        value={productForm.base_price_inr}
                        onChange={(e) => setProductForm({ ...productForm, base_price_inr: e.target.value })}
                        required
                      />
                    </div>
                    <div className="col-md-3">
                      <label className="form-label small fw-semibold mb-1">Typical Lead Time (Days) *</label>
                      <input
                        type="number"
                        min="1"
                        className="form-control form-control-sm font-mono"
                        placeholder="e.g. 14"
                        value={productForm.lead_time_days}
                        onChange={(e) => setProductForm({ ...productForm, lead_time_days: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  <div className="row g-3">
                    <div className={productFormMode === 'EDIT' ? 'col-md-4' : 'col-md-6'}>
                      <label className="form-label small fw-semibold mb-1">Surface Finish / Coating</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. Shellac / Epoxy Sealed"
                        value={productForm.surface_finish}
                        onChange={(e) => setProductForm({ ...productForm, surface_finish: e.target.value })}
                      />
                    </div>
                    <div className={productFormMode === 'EDIT' ? 'col-md-5' : 'col-md-6'}>
                      <label className="form-label small fw-semibold mb-1">Typical Castings / Application</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g. Pump Casings, Valve Bodies"
                        value={productForm.application}
                        onChange={(e) => setProductForm({ ...productForm, application: e.target.value })}
                      />
                    </div>
                    {productFormMode === 'EDIT' && (
                      <div className="col-md-3">
                        <label className="form-label small fw-semibold mb-1">Visibility Status</label>
                        <select
                          className="form-select form-select-sm"
                          value={productForm.status}
                          onChange={(e) => setProductForm({ ...productForm, status: e.target.value })}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="HIDDEN">HIDDEN</option>
                        </select>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="form-label small fw-semibold mb-1">Supported Material Options</label>
                    <div className="d-flex flex-wrap gap-1 mb-2">
                      {allChips.map((chip) => {
                        const selected = productForm.supported_list.includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            className={`btn btn-sm py-1 px-2 ${selected ? 'btn-kpc-cobalt' : 'btn-outline-secondary'}`}
                            onClick={() => toggleSupportedMaterialChip(chip)}
                          >
                            {selected && <i className="bi bi-check2 me-1"></i>}
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                    <div className="input-group input-group-sm" style={{ maxWidth: '340px' }}>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="+ Custom material (e.g. Gunmetal)"
                        value={customMaterialInput}
                        onChange={(e) => setCustomMaterialInput(e.target.value)}
                      />
                      <button type="button" className="btn btn-outline-kpc-slate" onClick={handleAddCustomMaterial}>
                        Add
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="form-label small fw-semibold mb-1">Technical Specifications *</label>
                    <textarea
                      rows="2"
                      className="form-control form-control-sm"
                      placeholder="Shrinkage allowance, core print clearance, coating, inspection details..."
                      value={productForm.description}
                      onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                      required
                    ></textarea>
                  </div>

                  {/* Direct Multi-Photo Uploader inside Add & Edit Modal */}
                  <div className="border rounded p-3 bg-light">
                    <div className="d-flex flex-wrap justify-content-between align-items-center mb-2 gap-2">
                      <label className="form-label small fw-bold text-kpc-slate mb-0">
                        <i className="bi bi-images text-kpc-cobalt me-1"></i>
                        Product Photos (Select or Drag &amp; Drop 1+ Real Photos)
                      </label>
                      <small className="text-muted font-mono">.jpg, .jpeg, .png, .webp</small>
                    </div>

                    {productFormMode === 'EDIT' && existingImages.length > 0 && (
                      <div className="mb-3">
                        <div className="small fw-semibold text-muted mb-1">
                          Saved Product Photos ({existingImages.length})
                        </div>
                        <div className="row g-2">
                          {existingImages.map((img) => (
                            <div key={img.id} className="col-6 col-md-3">
                              <div className={`border rounded p-2 bg-white h-100 d-flex flex-column ${img.is_primary ? 'border-primary border-2' : ''}`}>
                                <img
                                  src={img.image_url}
                                  alt={img.alt_text || productForm.name}
                                  className="w-100 rounded mb-1 border"
                                  style={{ height: '90px', objectFit: 'cover' }}
                                />
                                <div className="d-flex justify-content-between align-items-center mb-1">
                                  <span className={`badge ${img.is_primary ? 'bg-kpc-cobalt' : 'bg-secondary'}`} style={{ fontSize: '0.68rem' }}>
                                    {img.is_primary ? '\u2605 Main' : 'Photo'}
                                  </span>
                                </div>
                                <div className="d-flex gap-1 mt-auto">
                                  {!img.is_primary && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-kpc-cobalt py-0 flex-grow-1"
                                      onClick={() => handleSetPrimaryPhoto(editingProdId, img.id)}
                                    >
                                      &#9733; Set Main
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-danger py-0"
                                    onClick={() => handleDeleteProductPhoto(editingProdId, img.id)}
                                    title="Delete Photo"
                                  >
                                    <i className="bi bi-trash"></i>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div
                      className={`kpc-dropzone p-3 text-center bg-white ${draggingOver ? 'dragging' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDraggingOver(true);
                      }}
                      onDragLeave={() => setDraggingOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggingOver(false);
                        handleStageProductFiles(e.dataTransfer.files);
                      }}
                    >
                      <label className="btn btn-sm btn-outline-kpc-cobalt mb-1">
                        <i className="bi bi-cloud-arrow-up me-1"></i>
                        {productFormMode === 'EDIT' ? 'Add More Real Photos' : 'Select 1+ Real Photos from Computer'}
                        <input
                          type="file"
                          multiple
                          accept=".jpg,.jpeg,.png,.webp,.svg"
                          hidden
                          onChange={(e) => {
                            handleStageProductFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                        {stagedPhotos.length === 0
                          ? 'Drag & drop photos here or click above. First photo automatically becomes Main Catalogue Photo.'
                          : `${stagedPhotos.length} ${stagedPhotos.length === 1 ? 'photo' : 'photos'} ready to upload on save.`}
                      </div>
                    </div>

                    {stagedPhotos.length > 0 && (
                      <div className="row g-2 mt-2">
                        {stagedPhotos.map((sp) => (
                          <div key={sp.id} className="col-6 col-md-3">
                            <div className={`border rounded p-2 bg-white h-100 d-flex flex-column ${sp.isPrimary ? 'border-primary border-2' : ''}`}>
                              <img
                                src={sp.previewUrl}
                                alt={sp.file.name}
                                className="w-100 rounded mb-1 border"
                                style={{ height: '90px', objectFit: 'cover' }}
                              />
                              <div className="d-flex justify-content-between align-items-center mb-1">
                                <span className={`badge ${sp.isPrimary ? 'bg-kpc-cobalt' : 'bg-secondary'}`} style={{ fontSize: '0.68rem' }}>
                                  {sp.isPrimary ? '\u2605 Main' : 'Ready'}
                                </span>
                              </div>
                              <div className="d-flex gap-1 mt-auto">
                                {!sp.isPrimary && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-kpc-cobalt py-0 flex-grow-1"
                                    onClick={() => handleSetStagedPrimary(sp.id)}
                                  >
                                    &#9733; Set Main
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-danger py-0"
                                  onClick={() => handleRemoveStagedPhoto(sp.id)}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-sm btn-secondary" onClick={closeProductModal}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-kpc-cobalt fw-semibold" disabled={savingProduct}>
                    <i className="bi bi-check2-circle me-1"></i>
                    {savingProduct
                      ? 'Saving & Uploading...'
                      : productFormMode === 'ADD'
                        ? 'Save & Publish Pattern'
                        : 'Save Pattern Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Manage Categories & Sub-Categories Modal */}
      {catManagerOpen && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <div className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold mb-0">
                  <i className="bi bi-tags text-warning me-2"></i>Manage Categories &amp; Sub-Categories
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setCatManagerOpen(false)}></button>
              </div>
              <div className="modal-body d-grid gap-3">
                <div className="row g-3">
                  <div className="col-md-6">
                    <form noValidate onSubmit={handleCreateCategory} className="kpc-card p-3">
                      <label className="form-label small fw-semibold mb-1">Add Parent Category</label>
                      <div className="input-group input-group-sm">
                        <input
                          type="text"
                          className="form-control"
                          placeholder="e.g. Shell Moulding Tooling"
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                        />
                        <button type="submit" className="btn btn-kpc-slate">Add Category</button>
                      </div>
                    </form>
                  </div>
                  <div className="col-md-6">
                    <form noValidate onSubmit={handleCreateSubCategory} className="kpc-card p-3">
                      <label className="form-label small fw-semibold mb-1">Add Sub-Category</label>
                      <div className="row g-1">
                        <div className="col-5">
                          <select
                            className="form-select form-select-sm"
                            value={newSubCat.category_id}
                            onChange={(e) => setNewSubCat({ ...newSubCat, category_id: e.target.value })}
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="col-5">
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Sub-category..."
                            value={newSubCat.name}
                            onChange={(e) => setNewSubCat({ ...newSubCat, name: e.target.value })}
                          />
                        </div>
                        <div className="col-2">
                          <button type="submit" className="btn btn-sm btn-outline-kpc-cobalt w-100">+</button>
                        </div>
                      </div>
                    </form>
                  </div>
                </div>

                <div className="d-grid gap-2 small">
                  {categories.map((c) => (
                    <div key={c.id} className="border rounded p-2 bg-light">
                      {editingCat && editingCat.id === c.id ? (
                        <form noValidate onSubmit={handleSaveCategory} className="d-grid gap-2">
                          <div className="d-flex gap-2">
                            <input
                              type="text"
                              className="form-control form-control-sm"
                              value={editingCat.name}
                              onChange={(e) => setEditingCat({ ...editingCat, name: e.target.value })}
                              required
                            />
                            <select
                              className="form-select form-select-sm"
                              style={{ maxWidth: '130px' }}
                              value={editingCat.status || 'ACTIVE'}
                              onChange={(e) => setEditingCat({ ...editingCat, status: e.target.value })}
                            >
                              <option value="ACTIVE">ACTIVE</option>
                              <option value="HIDDEN">HIDDEN</option>
                            </select>
                            <button type="submit" className="btn btn-sm btn-kpc-cobalt px-3">Save</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary px-2"
                              onClick={() => setEditingCat(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="d-flex justify-content-between align-items-center fw-semibold">
                          <span>
                            {c.name}{' '}
                            {c.status !== 'ACTIVE' && (
                              <span className="badge bg-secondary font-mono ms-1" style={{ fontSize: '0.65rem' }}>
                                {c.status}
                              </span>
                            )}
                          </span>
                          <div className="d-flex align-items-center gap-2">
                            <button
                              type="button"
                              className="btn btn-link btn-sm text-kpc-cobalt p-0"
                              title="Edit Category"
                              onClick={() => setEditingCat({ ...c })}
                            >
                              <i className="bi bi-pencil"></i> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-link btn-sm text-danger p-0"
                              title="Delete Category"
                              onClick={() => handleDeleteCategory(c.id)}
                            >
                              <i className="bi bi-trash"></i>
                            </button>
                          </div>
                        </div>
                      )}
                      {c.sub_categories && c.sub_categories.length > 0 && (
                        <div className="d-flex flex-wrap gap-1 mt-2">
                          {c.sub_categories.map((sc) => (
                            <span key={sc.id} className="badge bg-white text-dark border d-inline-flex align-items-center gap-1">
                              {sc.name}
                              <button
                                type="button"
                                className="btn-close"
                                style={{ fontSize: '0.5rem' }}
                                onClick={() => handleDeleteSubCategory(sc.id)}
                              ></button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setCatManagerOpen(false)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assign Production Job Modal */}
      {assignModalOrder && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.7)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleAssignJob} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  Assign Production Job — <span className="font-mono">{assignModalOrder.order_number}</span>
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setAssignModalOrder(null)}></button>
              </div>
              <div className="modal-body">
                <div className="mb-2">
                  <label className="form-label small fw-semibold">Assign To Engineer</label>
                  <select
                    className="form-select form-select-sm"
                    value={assignForm.assigned_employee_id}
                    onChange={(e) => setAssignForm({ ...assignForm, assigned_employee_id: e.target.value })}
                    required
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} — {emp.department}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="row g-2 mb-2">
                  <div className="col-6">
                    <label className="form-label small">Workstation</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={assignForm.workstation}
                      onChange={(e) => setAssignForm({ ...assignForm, workstation: e.target.value })}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small">Priority</label>
                    <select
                      className="form-select form-select-sm"
                      value={assignForm.priority}
                      onChange={(e) => setAssignForm({ ...assignForm, priority: e.target.value })}
                    >
                      <option value="NORMAL">NORMAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="URGENT">URGENT</option>
                    </select>
                  </div>
                </div>
                <div className="mb-2">
                  <label className="form-label small">Shop Fabrication Instructions</label>
                  <textarea
                    rows="2"
                    className="form-control form-control-sm"
                    value={assignForm.instructions}
                    onChange={(e) => setAssignForm({ ...assignForm, instructions: e.target.value })}
                    placeholder="Specify shrinkage allowance, dowel pins, CMM check points..."
                  ></textarea>
                </div>
                {materials.length > 0 && (
                  <div className="row g-2 border-top pt-2 mt-2">
                    <div className="col-8">
                      <label className="form-label small mb-0">Allocate / Deduct Raw Material (Optional)</label>
                      <select
                        className="form-select form-select-sm"
                        value={assignForm.deduct_material_id}
                        onChange={(e) => setAssignForm({ ...assignForm, deduct_material_id: e.target.value })}
                      >
                        <option value="">None (No store deduction now)</option>
                        {materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.quantity_on_hand} {m.unit} avail.)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-4">
                      <label className="form-label small mb-0">Qty</label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        className="form-control form-control-sm font-mono"
                        placeholder="0"
                        value={assignForm.deduct_qty}
                        onChange={(e) => setAssignForm({ ...assignForm, deduct_qty: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAssignModalOrder(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt">
                  Assign &amp; Notify Employee Live
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {dispatchModalOrder && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1075 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form ref={dispatchFormRef} noValidate onSubmit={handleSubmitDispatch} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h6 className="modal-title fw-bold mb-0">
                  <i className="bi bi-truck me-2 text-kpc-amber"></i>
                  Dispatch &amp; LR Bilty &mdash; <span className="font-mono">{dispatchModalOrder.order_number}</span>
                </h6>
                <button type="button" className="btn-close btn-close-white" onClick={() => { setDispatchModalOrder(null); setDispatchErrors({}); }}></button>
              </div>
              <div className="modal-body d-grid gap-2">
                <div className="kpc-field-wrap">
                  <label className="form-label small fw-semibold mb-1">Transporter / Tempo Name *</label>
                  <input
                    data-field="transporter_name"
                    type="text"
                    className={`form-control form-control-sm ${dispatchErrors.transporter_name ? 'is-invalid' : ''}`}
                    value={dispatchForm.transporter_name}
                    onChange={(e) => {
                      setDispatchForm({ ...dispatchForm, transporter_name: e.target.value });
                      if (dispatchErrors.transporter_name) setDispatchErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={dispatchErrors.transporter_name} />
                </div>
                <div className="row g-2">
                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Vehicle No.</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      placeholder="GJ-01-AT-4582"
                      value={dispatchForm.vehicle_number}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, vehicle_number: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">LR / Bilty No.</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      value={dispatchForm.lr_number}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, lr_number: e.target.value })}
                    />
                  </div>
                </div>
                <div className="row g-2">
                  <div className="col-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Driver Mobile (10-digit)</label>
                    <input
                      data-field="driver_phone"
                      type="tel"
                      inputMode="numeric"
                      className={`form-control form-control-sm font-mono ${dispatchErrors.driver_phone ? 'is-invalid' : ''}`}
                      placeholder="e.g. 8128884549"
                      value={dispatchForm.driver_phone}
                      onChange={(e) => {
                        setDispatchForm({ ...dispatchForm, driver_phone: sanitizeMobileDigits(e.target.value) });
                        if (dispatchErrors.driver_phone) setDispatchErrors({});
                      }}
                    />
                    <FieldErrorBubble message={dispatchErrors.driver_phone} />
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Dispatch Date</label>
                    <input
                      type="date"
                      className="form-control form-control-sm font-mono"
                      value={dispatchForm.dispatch_date}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, dispatch_date: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Receiver / Foundry Gate Contact</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={dispatchForm.receiver_name}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, receiver_name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Dispatch / Crating Notes</label>
                  <textarea
                    rows="2"
                    className="form-control form-control-sm"
                    value={dispatchForm.dispatch_notes}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, dispatch_notes: e.target.value })}
                  ></textarea>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setDispatchModalOrder(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt fw-semibold">
                  <i className="bi bi-check2-circle me-1"></i>Generate Challan &amp; Mark Shipped
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Direct Walk-In / Phone Factory Order Modal */}
      {directOrderModalOpen && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.75)', zIndex: 1080 }}>
          <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
            <form ref={directOrderFormRef} noValidate onSubmit={handleCreateDirectOrder} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold mb-0">
                  <i className="bi bi-plus-circle text-kpc-amber me-2"></i>
                  Create Direct Walk-In / Phone Factory Order
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => { setDirectOrderModalOpen(false); setDirectOrderErrors({}); }}
                ></button>
              </div>
              <div className="modal-body d-grid gap-3">
                <div className="row g-2">
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Buyer / Foundry Name *</label>
                    <input
                      data-field="buyer_name"
                      type="text"
                      className={`form-control form-control-sm ${directOrderErrors.buyer_name ? 'is-invalid' : ''}`}
                      placeholder="e.g. Patel Foundry Works"
                      value={directOrderForm.buyer_name}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, buyer_name: e.target.value });
                        if (directOrderErrors.buyer_name) setDirectOrderErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={directOrderErrors.buyer_name} />
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Contact Mobile (10 digits)</label>
                    <input
                      data-field="buyer_phone"
                      type="tel"
                      inputMode="numeric"
                      className={`form-control form-control-sm font-mono ${directOrderErrors.buyer_phone ? 'is-invalid' : ''}`}
                      placeholder="e.g. 8128884549"
                      value={directOrderForm.buyer_phone}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, buyer_phone: sanitizeMobileDigits(e.target.value) });
                        if (directOrderErrors.buyer_phone) setDirectOrderErrors({});
                      }}
                    />
                    <FieldErrorBubble message={directOrderErrors.buyer_phone} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Company Name (Optional)</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Same as buyer if blank"
                      value={directOrderForm.company_name}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, company_name: e.target.value })}
                    />
                  </div>
                </div>

                <div className="row g-2">
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Buyer GSTIN (Optional)</label>
                    <input
                      data-field="buyer_gstin"
                      type="text"
                      maxLength={15}
                      className={`form-control form-control-sm font-mono ${directOrderErrors.buyer_gstin ? 'is-invalid' : ''}`}
                      placeholder="e.g. 24ABCDE1234F1Z5"
                      value={directOrderForm.buyer_gstin}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        const pos = resolvePlaceOfSupplyClient(
                          val,
                          directOrderForm.place_of_supply_code,
                          directOrderForm.place_of_supply_state
                        );
                        setDirectOrderForm({
                          ...directOrderForm,
                          buyer_gstin: val,
                          place_of_supply_code: pos.code,
                          place_of_supply_state: pos.name,
                        });
                        if (directOrderErrors.buyer_gstin) setDirectOrderErrors({});
                      }}
                    />
                    <FieldErrorBubble message={directOrderErrors.buyer_gstin} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Place of Supply (State)</label>
                    <select
                      className="form-select form-select-sm"
                      value={directOrderForm.place_of_supply_code}
                      onChange={(e) => {
                        const chosen = INDIAN_STATES.find((s) => s.code === e.target.value);
                        setDirectOrderForm({
                          ...directOrderForm,
                          place_of_supply_code: e.target.value,
                          place_of_supply_state: chosen?.name || 'Gujarat',
                        });
                      }}
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code} - {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Buyer Email (Optional)</label>
                    <input
                      data-field="buyer_email"
                      type="email"
                      className={`form-control form-control-sm ${directOrderErrors.buyer_email ? 'is-invalid' : ''}`}
                      placeholder="Link existing buyer account"
                      value={directOrderForm.buyer_email}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, buyer_email: e.target.value });
                        if (directOrderErrors.buyer_email) setDirectOrderErrors({});
                      }}
                    />
                    <FieldErrorBubble message={directOrderErrors.buyer_email} />
                  </div>
                </div>

                <div className="row g-2 border-top pt-2">
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Select Catalogue Pattern (Optional)</label>
                    <select
                      className="form-select form-select-sm"
                      value={directOrderForm.product_id}
                      onChange={(e) => {
                        const prodId = e.target.value;
                        const prod = products.find((p) => String(p.id) === prodId);
                        setDirectOrderForm({
                          ...directOrderForm,
                          product_id: prodId,
                          pattern_title: prod ? prod.name : directOrderForm.pattern_title,
                          material: prod ? prod.material : directOrderForm.material,
                          dimensions_mm: prod?.dimensions_mm || directOrderForm.dimensions_mm,
                          taxable_amount_inr: prod?.base_price_inr ? String(prod.base_price_inr) : directOrderForm.taxable_amount_inr,
                        });
                      }}
                    >
                      <option value="">Custom / Off-Catalogue Pattern</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-5 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Pattern Title *</label>
                    <input
                      data-field="pattern_title"
                      type="text"
                      className={`form-control form-control-sm ${directOrderErrors.pattern_title ? 'is-invalid' : ''}`}
                      placeholder="e.g. Cast Iron Pump Casing Split Pattern"
                      value={directOrderForm.pattern_title}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, pattern_title: e.target.value });
                        if (directOrderErrors.pattern_title) setDirectOrderErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={directOrderErrors.pattern_title} />
                  </div>
                  <div className="col-md-3 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Material *</label>
                    <input
                      data-field="material"
                      type="text"
                      className={`form-control form-control-sm ${directOrderErrors.material ? 'is-invalid' : ''}`}
                      placeholder="e.g. Seasoned Burma Teak / Al 6061"
                      value={directOrderForm.material}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, material: e.target.value });
                        if (directOrderErrors.material) setDirectOrderErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={directOrderErrors.material} />
                  </div>
                </div>

                <div className="row g-2">
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Dimensions (L × W × H mm)</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      placeholder="e.g. 540 x 380 x 260 mm"
                      value={directOrderForm.dimensions_mm}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, dimensions_mm: e.target.value })}
                    />
                  </div>
                  <div className="col-md-2 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Qty *</label>
                    <input
                      data-field="quantity"
                      type="number"
                      min="1"
                      className={`form-control form-control-sm font-mono ${directOrderErrors.quantity ? 'is-invalid' : ''}`}
                      value={directOrderForm.quantity}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, quantity: e.target.value });
                        if (directOrderErrors.quantity) setDirectOrderErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={directOrderErrors.quantity} />
                  </div>
                  <div className="col-md-3 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Agreed Taxable Amount (₹) *</label>
                    <input
                      data-field="taxable_amount_inr"
                      type="number"
                      min="1"
                      step="1"
                      className={`form-control form-control-sm font-mono ${directOrderErrors.taxable_amount_inr ? 'is-invalid' : ''}`}
                      placeholder="45000"
                      value={directOrderForm.taxable_amount_inr}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, taxable_amount_inr: e.target.value });
                        if (directOrderErrors.taxable_amount_inr) setDirectOrderErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={directOrderErrors.taxable_amount_inr} />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label small fw-semibold mb-1">Target Delivery Date</label>
                    <input
                      type="date"
                      className="form-control form-control-sm font-mono"
                      value={directOrderForm.expected_delivery_date}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, expected_delivery_date: e.target.value })}
                    />
                  </div>
                </div>

                {Number(directOrderForm.taxable_amount_inr || 0) > 0 && (() => {
                  const gstPreview = computeGstSplit(
                    Number(directOrderForm.taxable_amount_inr || 0),
                    directOrderForm.place_of_supply_code
                  );
                  return (
                    <div className="p-2 rounded border bg-light small font-mono d-flex flex-wrap justify-content-between align-items-center gap-2">
                      <span>
                        Taxable: <strong>{formatINR(gstPreview.subtotal_inr)}</strong> &bull;{' '}
                        {gstPreview.tax_type === 'INTER_STATE_IGST'
                          ? `IGST 18%: ${formatINR(gstPreview.igst_inr)}`
                          : `CGST 9% (${formatINR(gstPreview.cgst_inr)}) + SGST 9% (${formatINR(gstPreview.sgst_inr)})`}
                      </span>
                      <span className="fw-bold text-kpc-slate">
                        Grand Total (Incl. GST): {formatINR(gstPreview.total_inr)}
                      </span>
                    </div>
                  );
                })()}

                <div className="row g-2 border-top pt-2">
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Advance Paid (₹ Optional)</label>
                    <input
                      data-field="advance_amount_inr"
                      type="number"
                      min="0"
                      className={`form-control form-control-sm font-mono ${directOrderErrors.advance_amount_inr ? 'is-invalid' : ''}`}
                      placeholder="0"
                      value={directOrderForm.advance_amount_inr}
                      onChange={(e) => {
                        setDirectOrderForm({ ...directOrderForm, advance_amount_inr: e.target.value });
                        if (directOrderErrors.advance_amount_inr) setDirectOrderErrors({});
                      }}
                    />
                    <FieldErrorBubble message={directOrderErrors.advance_amount_inr} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Advance Mode</label>
                    <select
                      className="form-select form-select-sm"
                      value={directOrderForm.advance_mode}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, advance_mode: e.target.value })}
                    >
                      <option value="Cash / Direct">Cash / Direct</option>
                      <option value="UPI / QR">UPI / QR</option>
                      <option value="NEFT / RTGS">NEFT / RTGS</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold mb-1">Ref / UTR No. (Optional)</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      placeholder="UTR / Receipt #"
                      value={directOrderForm.advance_utr_ref}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, advance_utr_ref: e.target.value })}
                    />
                  </div>
                </div>

                <div className="row g-2 border-top pt-2">
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold mb-1">Direct Assign to Workshop Staff (Optional)</label>
                    <select
                      className="form-select form-select-sm"
                      value={directOrderForm.assigned_employee_id}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, assigned_employee_id: e.target.value })}
                    >
                      <option value="">Leave Unassigned (Assign Later)</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name} — {emp.department}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold mb-1">Delivery / Foundry Address</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Optional dispatch address"
                      value={directOrderForm.shipping_address}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, shipping_address: e.target.value })}
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label small fw-semibold mb-1">Shop Fabrication Instructions for Craftsman</label>
                    <textarea
                      rows="2"
                      className="form-control form-control-sm"
                      placeholder="Shrinkage allowance, core print clearance, coating, inspection instructions..."
                      value={directOrderForm.instructions}
                      onChange={(e) => setDirectOrderForm({ ...directOrderForm, instructions: e.target.value })}
                    ></textarea>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setDirectOrderModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-kpc-amber fw-semibold" disabled={savingDirectOrder}>
                  <i className="bi bi-check2-circle me-1"></i>
                  {savingDirectOrder ? 'Creating Order...' : 'Create Order, Job & GST Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedChallanOrder && (
        <ChallanModal
          order={selectedChallanOrder}
          companyInfo={companyInfo}
          customLogoUrl={customLogoUrl}
          onClose={() => setSelectedChallanOrder(null)}
        />
      )}

      <InvoiceModal
        invoice={selectedInvoice}
        quotation={selectedQuotePrint}
        companyInfo={companyInfo}
        customLogoUrl={customLogoUrl}
        canPay={false}
        onClose={() => {
          setSelectedInvoice(null);
          setSelectedQuotePrint(null);
        }}
      />

      {previewDoc && (
        <CADPreviewModal
          doc={previewDoc.doc}
          rfqTitle={previewDoc.title}
          onClose={() => setPreviewDoc(null)}
        />
      )}

      {jobCardModalJob && (
        <JobCardModal
          job={jobCardModalJob}
          companyInfo={companyInfo}
          customLogoUrl={customLogoUrl}
          onClose={() => setJobCardModalJob(null)}
        />
      )}

      {/* Resolve Workshop Issue Modal */}
      {resolveIssueModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmResolveIssue} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-tools me-2 text-kpc-amber"></i>Resolve Workshop Issue
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setResolveIssueModal(null)}></button>
              </div>
              <div className="modal-body">
                <div className="small fw-semibold mb-2 text-kpc-slate">{resolveIssueModal.title}</div>
                <label className="form-label small fw-semibold">Admin Resolution Notes</label>
                <textarea
                  rows="3"
                  className="form-control form-control-sm"
                  value={resolveIssueNotes}
                  onChange={(e) => setResolveIssueNotes(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setResolveIssueModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-success">Mark Issue Resolved</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Cancel Order Modal */}
      {cancelOrderModalId && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmAdminCancelOrder} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-x-circle me-2 text-kpc-amber"></i>Admin Order Cancellation
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setCancelOrderModalId(null)}></button>
              </div>
              <div className="modal-body">
                <label className="form-label small fw-semibold">Cancellation Reason</label>
                <textarea
                  rows="2"
                  className="form-control form-control-sm"
                  value={cancelOrderReason}
                  onChange={(e) => setCancelOrderReason(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setCancelOrderModalId(null)}>Keep Order</button>
                <button type="submit" className="btn btn-sm btn-danger">Confirm Cancellation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reply to Customer Inquiry Modal */}
      {replyInquiryModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmReplyInquiry} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-reply me-2 text-kpc-amber"></i>Reply to Customer Inquiry
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setReplyInquiryModal(null)}></button>
              </div>
              <div className="modal-body">
                <div className="small text-muted mb-2">
                  <strong>{replyInquiryModal.subject}</strong> &mdash; {replyInquiryModal.name}
                </div>
                <div className="mb-2">
                  <label className="form-label small fw-semibold">Ticket Status</label>
                  <select
                    className="form-select form-select-sm"
                    value={replyInquiryStatus}
                    onChange={(e) => setReplyInquiryStatus(e.target.value)}
                  >
                    <option value="RESPONDED">RESPONDED</option>
                    <option value="RESOLVED">RESOLVED</option>
                  </select>
                </div>
                <label className="form-label small fw-semibold">Reply Message (Triggers Automated Notification)</label>
                <textarea
                  rows="3"
                  className="form-control form-control-sm"
                  value={replyInquiryText}
                  onChange={(e) => setReplyInquiryText(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setReplyInquiryModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt">Send Automated Reply</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Customer QA Ticket / Complaint Modal */}
      {resolveComplaintModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmResolveComplaint} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-check2-circle me-2 text-kpc-amber"></i>Resolve Customer QA Ticket
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setResolveComplaintModal(null)}></button>
              </div>
              <div className="modal-body">
                <div className="small fw-semibold mb-1">{resolveComplaintModal.subject}</div>
                <div className="small text-muted mb-2">{resolveComplaintModal.description}</div>
                <div className="mb-2">
                  <label className="form-label small fw-semibold">Status</label>
                  <select
                    className="form-select form-select-sm"
                    value={resolveComplaintStatus}
                    onChange={(e) => setResolveComplaintStatus(e.target.value)}
                  >
                    <option value="RESOLVED">RESOLVED</option>
                    <option value="IN_REVIEW">IN_REVIEW</option>
                  </select>
                </div>
                <label className="form-label small fw-semibold">Official Resolution Note (Notifies Customer)</label>
                <textarea
                  rows="3"
                  className="form-control form-control-sm"
                  value={resolveComplaintText}
                  onChange={(e) => setResolveComplaintText(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setResolveComplaintModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-success">Save Resolution &amp; Notify</button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
