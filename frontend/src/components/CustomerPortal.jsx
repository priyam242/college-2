import React, { useEffect, useRef, useState } from 'react';
import {
  INDIAN_STATES,
  PRE_MACHINING_STAGES,
  STAGE_LABEL_MAP,
  computeGstSplit,
  formatINR,
  isValidGSTIN,
  resolvePlaceOfSupplyClient,
} from '../constants';
import { apiBootstrapOnce, apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { validateCadFiles } from '../utils/imageCompressor';
import {
  findFirstFieldError,
  sanitizeMobileDigits,
  validateGSTINFormat,
  validateHttpUrl,
  validateIndianPhone,
  validateIndianPincode,
  validateMinLength,
  validateNumberRange,
  validatePANFormat,
} from '../utils/validators';
import InvoiceModal from './InvoiceModal';
import ChallanModal from './ChallanModal';
import CADPreviewModal from './CADPreviewModal';
import ChangePasswordCard from './ChangePasswordCard';
import FieldErrorBubble from './FieldErrorBubble';
import Sidebar from './Sidebar';
import SubTabBar from './SubTabBar';

function formatShortDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function SimpleCustomerOrderTracker({ order }) {
  if (!order) return null;
  const job = order.jobs?.[0] || null;
  const jobSimple = job?.simple_status || (job?.status === 'COMPLETED' ? 'COMPLETED' : null);
  const isDelivered = ['DELIVERED_ACCEPTED', 'ORDER_COMPLETED'].includes(order.status);
  const isDispatched =
    ['READY_FOR_DISPATCH', 'SHIPPED_IN_TRANSIT'].includes(order.status) || jobSimple === 'COMPLETED';
  const isCancelled = order.status === 'CANCELLED';

  const activeStep = isCancelled
    ? 1
    : isDelivered
    ? 5
    : isDispatched
    ? 4
    : (job?.assigned_employee_id || job?.started_at)
    ? 3
    : 2;

  const steps = [
    { num: 1, label: '1. Inquiry / Quote' },
    { num: 2, label: '2. Order Confirmed' },
    { num: 3, label: '3. Pending (In Fabrication)' },
    { num: 4, label: '4. Completed & Dispatched' },
  ];

  const primaryTitle = order.items?.[0]?.item_name || job?.title || order.order_number;

  return (
    <div className="p-3 border rounded bg-light">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <div className="fw-bold text-kpc-slate">{primaryTitle}</div>
          <div className="small text-muted">
            {job?.assigned_employee_id
              ? `Assigned Craftsman: ${job.assigned_employee_name || 'Workshop Team'}`
              : 'Queued for workshop allocation'}
          </div>
        </div>
        <div>
          {isCancelled ? (
            <span className="badge bg-danger font-mono px-2 py-1">CANCELLED</span>
          ) : isDelivered ? (
            <span className="badge bg-success font-mono px-2 py-1">&#9989; COMPLETED</span>
          ) : isDispatched ? (
            <span className="badge bg-kpc-cobalt font-mono px-2 py-1">
              {order.status === 'SHIPPED_IN_TRANSIT' ? 'DISPATCHED IN TRANSIT' : 'READY FOR DISPATCH'}
            </span>
          ) : (
            <span className="badge bg-warning text-dark font-mono px-2 py-1">&#9203; PENDING</span>
          )}
        </div>
      </div>

      <div className="row g-2">
        {steps.map((st) => {
          const isDone = activeStep > st.num;
          const isCurrent = activeStep === st.num && !isCancelled;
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
      {cancelOrderModalId && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.7)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmCancelOrder} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-x-circle me-2 text-kpc-amber"></i>Cancel Pre-Machining Order
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setCancelOrderModalId(null)}></button>
              </div>
              <div className="modal-body">
                <label className="form-label small fw-semibold">Reason for pre-machining order cancellation</label>
                <textarea
                  rows="2"
                  className="form-control form-control-sm"
                  value={cancelOrderReason}
                  onChange={(e) => setCancelOrderReason(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setCancelOrderModalId(null)}>
                  Keep Order
                </button>
                <button type="submit" className="btn btn-sm btn-danger">
                  Confirm Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

export default function CustomerPortal({
  user,
  companyInfo = null,
  initialBootstrap = null,
  onConsumeBootstrap,
  refreshTrigger,
  prefilledProduct,
  onClearPrefill,
  requestedTab,
  onTabChange,
  onNotificationsSync,
  onBadgeCountSync,
  onUserUpdated,
  sidebarCollapsed = false,
  mobileSidebarOpen = false,
  onCloseMobileSidebar,
  onGoPublicHome,
  onLogout,
}) {
  const [tab, setTab] = useState(prefilledProduct ? 'rfq' : requestedTab?.tab || 'overview');
  const [quotesSubTab, setQuotesSubTab] = useState(requestedTab?.subTab || 'quotes');
  const [ordersSubTab, setOrdersSubTab] = useState('active');
  const [supportSubTab, setSupportSubTab] = useState('tickets');

  const handleSelectTab = (nextTab) => {
    setTab(nextTab);
    onTabChange?.(nextTab);
  };
  const [rfqs, setRfqs] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [orders, setOrders] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [products, setProducts] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedQuotePrint, setSelectedQuotePrint] = useState(null);
  const [selectedChallanOrder, setSelectedChallanOrder] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [negModal, setNegModal] = useState(null);
  const [negForm, setNegForm] = useState({ target_price_inr: '', feedback: '' });
  const [cancelOrderModalId, setCancelOrderModalId] = useState(null);
  const [cancelOrderReason, setCancelOrderReason] = useState('Specification / design revision needed');
  const [acceptModalQuote, setAcceptModalQuote] = useState(null);
  const [acceptForm, setAcceptForm] = useState({
    advance_payment_mode: 'UPI / QR',
    advance_utr_ref: '',
    advance_amount_inr: '',
    billing_gstin: '',
    place_of_supply_code: '24',
    place_of_supply_state: 'Gujarat',
    shipping_address: '',
    delivery_notes: '',
  });
  const [feedback, setFeedback] = useState('');
  const [connError, setConnError] = useState(false);
  const [rfqErrors, setRfqErrors] = useState({});
  const [profileErrors, setProfileErrors] = useState({});
  const [compErrors, setCompErrors] = useState({});
  const [reviewErrors, setReviewErrors] = useState({});
  const [acceptErrors, setAcceptErrors] = useState({});
  const [negErrors, setNegErrors] = useState({});
  const [cancelOrderErrors, setCancelOrderErrors] = useState({});
  const rfqFormRef = useRef(null);
  const profileFormRef = useRef(null);
  const compFormRef = useRef(null);
  const reviewFormRef = useRef(null);
  const acceptFormRef = useRef(null);
  const negFormRef = useRef(null);
  const cancelOrderFormRef = useRef(null);
  const hasLoadedRef = useRef(false);
  const lastBootstrapRef = useRef(null);
  const lastRefreshRef = useRef(refreshTrigger);

  const [rfqForm, setRfqForm] = useState({
    title: prefilledProduct ? `Custom ${prefilledProduct.name}` : '',
    pattern_type: prefilledProduct?.pattern_type || 'Split Pattern',
    material_preference: prefilledProduct?.material || 'Aluminium 6061',
    casting_alloy: 'Grey Cast Iron',
    shrinkage_allowance: '1.0%',
    custom_shrinkage: '',
    draft_angle: '1.5°',
    tolerance_spec: prefilledProduct?.tolerance_grade || '±0.05 mm CNC',
    core_box_required: true,
    length_mm: 500,
    width_mm: 380,
    height_mm: 240,
    complexity: 'MEDIUM',
    core_boxes_count: 1,
    quantity: 1,
    application_industry: 'Industrial Foundry Casting',
    target_delivery_date: '2026-12-30',
    external_cad_url: '',
    notes: '',
    product_id: prefilledProduct?.id || '',
  });
  const [cadFiles, setCadFiles] = useState([]);
  const [cadError, setCadError] = useState('');

  const [profileForm, setProfileForm] = useState({
    full_name: user.full_name || '',
    phone: sanitizeMobileDigits(user.phone || ''),
    company_name: user.business_profile?.company_name || '',
    gstin: user.business_profile?.gstin || '',
    pan: user.business_profile?.pan || '',
    industry_type: user.business_profile?.industry_type || '',
    billing_address: user.business_profile?.billing_address || '',
    shipping_address: user.business_profile?.shipping_address || '',
    city: user.business_profile?.city || 'Ahmedabad',
    state: user.business_profile?.state || 'Gujarat',
    place_of_supply_code: user.business_profile?.place_of_supply_code || '24',
    place_of_supply_state: user.business_profile?.place_of_supply_state || user.business_profile?.state || 'Gujarat',
    pincode: user.business_profile?.pincode || '',
    contact_person: user.business_profile?.contact_person || user.full_name,
  });

  const [reviewForm, setReviewForm] = useState({ product_id: '', rating: 5, title: '', comment: '' });
  const [compForm, setCompForm] = useState({ order_id: '', subject: '', description: '', priority: 'MEDIUM' });

  useEffect(() => {
    if (requestedTab?.tab && !prefilledProduct) {
      const mapped = requestedTab.tab === 'quotations' ? 'quotes' : requestedTab.tab;
      setTab(mapped);
      if (mapped === 'quotes' && requestedTab?.subTab) {
        setQuotesSubTab(requestedTab.subTab);
      }
    }
  }, [requestedTab]);

  useEffect(() => {
    if (prefilledProduct) {
      setTab('rfq');
      setRfqForm((prev) => ({
        ...prev,
        title: `Custom ${prefilledProduct.name}`,
        pattern_type: prefilledProduct.pattern_type,
        material_preference: prefilledProduct.material,
        tolerance_spec: prefilledProduct.tolerance_grade || '±0.05 mm CNC',
        product_id: prefilledProduct.id,
      }));
    }
  }, [prefilledProduct]);

  const applyBootstrap = (boot) => {
    hasLoadedRef.current = true;
    setConnError(false);
    const rfqD = Array.isArray(boot?.rfqs) ? boot.rfqs : [];
    const qD = Array.isArray(boot?.quotations) ? boot.quotations : [];
    const ordD = Array.isArray(boot?.orders) ? boot.orders : [];
    const invD = Array.isArray(boot?.invoices) ? boot.invoices : [];
    const prodD = Array.isArray(boot?.products) ? boot.products : [];
    const inqD = Array.isArray(boot?.inquiries) ? boot.inquiries : [];
    const compD = Array.isArray(boot?.complaints) ? boot.complaints : [];
    setRfqs(rfqD);
    setQuotes(qD);
    setOrders(ordD);
    setInvoices(invD);
    setProducts(prodD);
    setInquiries(inqD);
    setComplaints(compD);
    if (Array.isArray(boot?.notifications)) {
      onNotificationsSync?.(boot.notifications);
    }
    const openRfqs = rfqD.filter((r) => !['CANCELLED', 'CLOSED', 'ACCEPTED'].includes(r.status)).length;
    const openQuotes = qD.filter((q) => q.status === 'SENT').length;
    const openOrders = ordD.filter((o) => !['ORDER_COMPLETED', 'CANCELLED'].includes(o.status)).length;
    onBadgeCountSync?.(openRfqs + openQuotes + openOrders);
    if (prodD.length > 0 && !reviewForm.product_id) {
      setReviewForm((r) => ({ ...r, product_id: prodD[0].id }));
    }
  };

  const loadAll = async (force = false) => {
    const fetchOnce = () => apiBootstrapOnce('/api/bootstrap/customer', force);
    try {
      let boot;
      try {
        boot = await fetchOnce();
      } catch {
        await new Promise((r) => setTimeout(r, 350));
        boot = await fetchOnce();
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

  const handleSubmitRFQ = async (e) => {
    e.preventDefault();
    setFeedback('');
    const checks = [
      { field: 'title', error: validateMinLength(rfqForm.title, 3, 'Pattern / Component Title') },
      ...(rfqForm.shrinkage_allowance === 'Custom'
        ? [{ field: 'custom_shrinkage', error: validateMinLength(rfqForm.custom_shrinkage, 2, 'Custom Shrinkage %') }]
        : []),
      { field: 'length_mm', error: validateNumberRange(rfqForm.length_mm, 'Length (mm)', { min: 10, max: 10000 }) },
      { field: 'width_mm', error: validateNumberRange(rfqForm.width_mm, 'Width (mm)', { min: 10, max: 10000 }) },
      { field: 'height_mm', error: validateNumberRange(rfqForm.height_mm, 'Height (mm)', { min: 10, max: 10000 }) },
      { field: 'quantity', error: validateNumberRange(rfqForm.quantity, 'Quantity', { min: 1, max: 5000 }) },
      { field: 'external_cad_url', error: validateHttpUrl(rfqForm.external_cad_url, false, 'External Cloud CAD URL') },
    ];
    const firstErr = findFirstFieldError(checks, rfqFormRef);
    if (firstErr) {
      setRfqErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setRfqErrors({});
    const fd = new FormData();
    const effShrinkage =
      rfqForm.shrinkage_allowance === 'Custom'
        ? (rfqForm.custom_shrinkage || 'Custom 1.2%')
        : rfqForm.shrinkage_allowance;

    Object.entries(rfqForm).forEach(([k, v]) => {
      if (k === 'custom_shrinkage') return;
      if (k === 'shrinkage_allowance') {
        fd.append(k, effShrinkage);
        return;
      }
      if (k === 'core_box_required') {
        fd.append(k, v ? 'true' : 'false');
        return;
      }
      if (v !== '' && v !== null && v !== undefined) {
        fd.append(k, String(v));
      }
    });
    for (const f of cadFiles) {
      fd.append('files', f);
    }

    try {
      const created = await apiFetch('/api/rfqs', { method: 'POST', body: fd });
      realtimeBus.publishLocal('RFQ_SUBMITTED', created);
      setFeedback(`RFQ ${created.rfq_number} submitted with Foundry Engineering specs — Admin notified in real time!`);
      setCadFiles([]);
      setCadError('');
      setRfqForm((p) => ({ ...p, title: '', external_cad_url: '', notes: '' }));
      if (onClearPrefill) onClearPrefill();
      await loadAll();
      setQuotesSubTab('inquiries');
      setTab('quotes');
    } catch (err) {
      setFeedback(`RFQ Error: ${err.message}`);
    }
  };

  const openAcceptQuoteModal = (q) => {
    const pos = resolvePlaceOfSupplyClient(
      q.buyer_gstin || profileForm.gstin,
      q.place_of_supply_code || profileForm.place_of_supply_code,
      q.place_of_supply_state || profileForm.place_of_supply_state || profileForm.state
    );
    const liveSplit = computeGstSplit(q.subtotal_inr, pos.code);
    setAcceptModalQuote(q);
    setAcceptForm({
      advance_payment_mode: 'UPI / QR',
      advance_utr_ref: '',
      advance_amount_inr: String(Math.round(Number(liveSplit.total_inr || 0) * 0.5)),
      billing_gstin: q.buyer_gstin || profileForm.gstin || '',
      place_of_supply_code: pos.code,
      place_of_supply_state: pos.name,
      shipping_address: profileForm.shipping_address || profileForm.billing_address || '',
      delivery_notes: '',
    });
  };

  const handleQuoteDecision = async (quoteId, action, customFeedback = null, targetPrice = null, extraPayload = {}) => {
    const note =
      customFeedback ||
      (action === 'ACCEPT' ? 'Approved for immediate pattern fabrication' : action);
    try {
      const payload = { action, feedback: note, ...extraPayload };
      if (targetPrice) payload.target_price_inr = Number(targetPrice);
      const res = await apiFetch(`/api/quotations/${quoteId}/decision`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      realtimeBus.publishLocal('QUOTATION_DECISION', res);
      setNegModal(null);
      setAcceptModalQuote(null);
      setFeedback(
        action === 'ACCEPT'
          ? `Quotation Accepted! Order ${res.created_order?.order_number} & Job ${res.created_order?.job_code} confirmed.`
          : `Quotation response recorded: ${res.status}`
      );
      await loadAll();
      if (action === 'ACCEPT') setTab('orders');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleCancelRfq = async (rfqId) => {
    if (!window.confirm('Cancel this Pattern Order Inquiry before quotation acceptance?')) return;
    try {
      const res = await apiFetch(`/api/rfqs/${rfqId}/cancel`, { method: 'POST' });
      realtimeBus.publishLocal('RFQ_CANCELLED', res);
      setFeedback(`Inquiry ${res.rfq_number} cancelled.`);
      await loadAll();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleCancelOrder = (orderId) => {
    setCancelOrderReason('Specification / design revision needed');
    setCancelOrderModalId(orderId);
  };

  const handleConfirmCancelOrder = async (e) => {
    e.preventDefault();
    if (!cancelOrderModalId) return;
    const reasonErr = validateMinLength(cancelOrderReason, 3, 'Cancellation reason');
    if (reasonErr) {
      setFeedback(`Error: ${reasonErr}`);
      return;
    }
    try {
      const res = await apiFetch(`/api/orders/${cancelOrderModalId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelOrderReason.trim() || 'Specification / design revision needed' }),
      });
      realtimeBus.publishLocal('ORDER_CANCELLED', res);
      setCancelOrderModalId(null);
      setFeedback(`Order ${res.order_number} cancelled.`);
      await loadAll();
    } catch (err) {
      setFeedback(`Cancellation blocked: ${err.message}`);
    }
  };

  const handleConfirmDelivery = async (orderId) => {
    try {
      const res = await apiFetch(`/api/orders/${orderId}/confirm-delivery`, { method: 'POST' });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', res);
      setFeedback('Delivery confirmed & accepted! You can now download your final GST Tax Invoice and post a verified review.');
      await loadAll();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleRepeatOrder = async (rfqId) => {
    if (!rfqId) return;
    try {
      const cloned = await apiFetch(`/api/rfqs/${rfqId}/repeat`, { method: 'POST' });
      realtimeBus.publishLocal('RFQ_SUBMITTED', cloned);
      setFeedback(`Repeat Inquiry ${cloned.rfq_number} created from previous pattern specs!`);
      await loadAll();
      setQuotesSubTab('inquiries');
      setTab('quotes');
    } catch (err) {
      setFeedback(`Repeat Order Error: ${err.message}`);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'full_name', error: validateMinLength(profileForm.full_name, 2, 'Full Name') },
        { field: 'phone', error: validateIndianPhone(profileForm.phone, false, 'Mobile Phone') },
        { field: 'company_name', error: validateMinLength(profileForm.company_name, 2, 'Company Name') },
        { field: 'gstin', error: validateGSTINFormat(profileForm.gstin, false) },
      ],
      profileFormRef
    );
    if (firstErr) {
      setProfileErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    const extraErr =
      validatePANFormat(profileForm.pan, false) ||
      validateIndianPincode(profileForm.pincode, false);
    if (extraErr) {
      setFeedback(`Error: ${extraErr}`);
      return;
    }
    setProfileErrors({});
    try {
      const cleanProfile = {
        ...profileForm,
        phone: sanitizeMobileDigits(profileForm.phone) || '',
      };
      const updatedUser = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(cleanProfile),
      });
      await apiFetch('/api/auth/business-profile', {
        method: 'PUT',
        body: JSON.stringify(cleanProfile),
      });
      onUserUpdated?.(updatedUser);
      setFeedback('Personal & Business GSTIN Profile saved.');
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'product_id', error: !reviewForm.product_id ? 'Please select a product to review.' : null },
        { field: 'rating', error: validateNumberRange(reviewForm.rating, 'Rating', { min: 1, max: 5 }) },
        { field: 'title', error: validateMinLength(reviewForm.title, 2, 'Review Headline') },
        { field: 'comment', error: validateMinLength(reviewForm.comment, 3, 'Review Comment') },
      ],
      reviewFormRef
    );
    if (firstErr) {
      setReviewErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setReviewErrors({});
    try {
      await apiFetch('/api/catalogue/reviews', {
        method: 'POST',
        body: JSON.stringify({
          ...reviewForm,
          title: reviewForm.title.trim(),
          comment: reviewForm.comment.trim(),
          product_id: Number(reviewForm.product_id),
          rating: Number(reviewForm.rating),
        }),
      });
      setReviewForm((r) => ({ ...r, title: '', comment: '' }));
      setFeedback('Verified product review published.');
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleComplaintSubmit = async (e) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'subject', error: validateMinLength(compForm.subject, 2, 'Ticket Subject') },
        { field: 'description', error: validateMinLength(compForm.description, 5, 'Issue Description') },
      ],
      compFormRef
    );
    if (firstErr) {
      setCompErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setCompErrors({});
    try {
      await apiFetch('/api/billing/complaints', {
        method: 'POST',
        body: JSON.stringify({
          ...compForm,
          subject: compForm.subject.trim(),
          description: compForm.description.trim(),
          order_id: compForm.order_id ? Number(compForm.order_id) : null,
        }),
      });
      setCompForm({ order_id: '', subject: '', description: '', priority: 'MEDIUM' });
      setFeedback('Support ticket submitted to KPC QA Desk.');
      await loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const customerSidebarGroups = [
    {
      heading: 'NAVIGATION',
      items: [
        { key: 'overview', label: 'Overview', icon: 'bi-speedometer2' },
        { key: 'rfq', label: 'New Custom CAD Inquiry', icon: 'bi-file-earmark-plus' },
        { key: 'quotes', label: 'My Inquiries & Quotes', icon: 'bi-file-earmark-check', badge: rfqs.length + quotes.length },
        { key: 'orders', label: 'Active Orders & Live Tracking', icon: 'bi-gear-wide-connected', badge: orders.length },
        { key: 'invoices', label: 'GST Invoices & Payments', icon: 'bi-receipt', badge: invoices.length },
        { key: 'support', label: 'Support & Reviews', icon: 'bi-headset' },
        { key: 'profile', label: 'Profile & Password', icon: 'bi-person-gear' },
      ],
    },
  ];

  const activeCustomerTabLabel =
    customerSidebarGroups
      .flatMap((g) => g.items)
      .find((item) => item.key === tab)?.label || 'Overview';

  return (
    <div className="kpc-portal-layout">
      <Sidebar
        mode="portal"
        role="CUSTOMER"
        user={user}
        companyInfo={companyInfo}
        activeKey={tab}
        onSelect={handleSelectTab}
        groups={customerSidebarGroups}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={onCloseMobileSidebar}
        onGoPublicHome={onGoPublicHome}
        onLogout={onLogout}
      />
      <div className="kpc-portal-main">
        <div className="kpc-portal-breadcrumb d-flex flex-wrap justify-content-between align-items-center gap-2 px-3 py-2 mb-3 bg-white border rounded-3 shadow-sm">
          <div className="d-flex align-items-center gap-2 small">
            <span className="text-muted fw-semibold">Buyer Portal</span>
            <span className="text-muted">/</span>
            <span className="fw-bold text-kpc-slate">{activeCustomerTabLabel}</span>
            {(() => {
              const rawCompany = (user.business_profile?.company_name || '').trim();
              const cleanCompany =
                rawCompany && !['none', 'null', 'n/a', 'na', 'unregistered'].includes(rawCompany.toLowerCase())
                  ? rawCompany
                  : '';
              const cleanGstin =
                user.business_profile?.gstin && user.business_profile.gstin.toLowerCase() !== 'none'
                  ? user.business_profile.gstin
                  : '';
              if (!cleanCompany) return null;
              return (
                <span className="text-muted d-none d-md-inline">
                  &middot; {cleanCompany}
                  {cleanGstin ? ` (${cleanGstin})` : ''}
                </span>
              );
            })()}
          </div>
        </div>

      {connError && (
        <div className="alert alert-warning py-2 small d-flex justify-content-between align-items-center">
          <span><i className="bi bi-wifi-off me-2"></i>Connection interrupted while refreshing customer data.</span>
          <button className="btn btn-sm btn-kpc-cobalt" onClick={loadAll}>
            <i className="bi bi-arrow-clockwise me-1"></i>Reconnect
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`alert ${
            /error|invalid|must be|enter a valid|required|cannot|blocked/i.test(feedback)
              ? 'alert-danger'
              : 'alert-info'
          } py-2 small d-flex justify-content-between align-items-center`}
        >
          <span>{feedback}</span>
          <button className="btn-close btn-sm" onClick={() => setFeedback('')}></button>
        </div>
      )}

      {/* Overview Dashboard */}
      {tab === 'overview' && (
        <div className="d-grid gap-3">
          <div className="row g-3">
            <div className="col-6 col-md-3">
              <div className="kpc-card kpc-kpi-card p-3 h-100">
                <div className="small text-muted">Custom CAD Inquiries</div>
                <div className="fs-3 fw-bold text-kpc-slate font-mono">{rfqs.length}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="kpc-card kpc-kpi-card accent-amber p-3 h-100">
                <div className="small text-muted">Official Quotes Received</div>
                <div className="fs-3 fw-bold text-kpc-amber font-mono">{quotes.length}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="kpc-card kpc-kpi-card p-3 h-100">
                <div className="small text-muted">Active Tooling Orders</div>
                <div className="fs-3 fw-bold text-kpc-cobalt font-mono">{orders.length}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="kpc-card kpc-kpi-card accent-slate p-3 h-100">
                <div className="small text-muted">GST Tax Invoices</div>
                <div className="fs-3 fw-bold text-kpc-slate font-mono">{invoices.length}</div>
              </div>
            </div>
          </div>

          <div className="kpc-card p-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <div>
                <h5 className="fw-bold text-kpc-slate mb-1">Quick B2B Tooling Actions</h5>
                <div className="small text-muted">
                  Upload 2D/3D CAD files, accept quotations, or monitor 11-stage CNC &amp; wood fabrication progress.
                </div>
              </div>
              <div className="d-flex flex-wrap gap-2">
                <button type="button" className="btn btn-sm btn-kpc-amber fw-semibold" onClick={() => setTab('rfq')}>
                  <i className="bi bi-file-earmark-plus me-1"></i>New Custom CAD Inquiry
                </button>
                <button type="button" className="btn btn-sm btn-kpc-cobalt" onClick={() => setTab('quotes')}>
                  <i className="bi bi-file-earmark-check me-1"></i>Review Quotations ({quotes.length})
                </button>
                <button type="button" className="btn btn-sm btn-outline-kpc-slate" onClick={() => onGoPublicHome?.()}>
                  <i className="bi bi-grid me-1"></i>Browse Pattern Catalogue
                </button>
              </div>
            </div>
            {orders.length > 0 ? (
              <SimpleCustomerOrderTracker order={orders[0]} />
            ) : (
              <div className="p-3 bg-light border rounded small text-muted">
                No active shop-floor orders yet. Browse our pattern catalogue or submit a custom CAD inquiry to begin.
              </div>
            )}
          </div>
        </div>
      )}

      {/* RentShield-Style Active & Pending Orders + Completed Ledger */}
      {tab === 'orders' && (() => {
        const pendingQuotes = quotes.filter((q) => !['ACCEPTED', 'REJECTED'].includes(q.status));
        const activeOrders = orders.filter(
          (o) => !['DELIVERED_ACCEPTED', 'ORDER_COMPLETED', 'CANCELLED'].includes(o.status)
        );
        const completedOrders = orders.filter((o) =>
          ['DELIVERED_ACCEPTED', 'ORDER_COMPLETED'].includes(o.status)
        );

        return (
          <div className="d-grid gap-3">
            <SubTabBar
              tabs={[
                { key: 'active', label: 'Active & Pending Orders', icon: 'bi-hourglass-split', badge: activeOrders.length },
                { key: 'completed', label: 'Completed Orders & Past Records', icon: 'bi-check2-circle', badge: completedOrders.length },
              ]}
              activeKey={ordersSubTab}
              onChange={setOrdersSubTab}
              rightSlot={
                pendingQuotes.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-cobalt fw-semibold"
                    onClick={() => {
                      setQuotesSubTab('quotes');
                      setTab('quotes');
                    }}
                  >
                    <i className="bi bi-file-earmark-check me-1"></i>
                    {pendingQuotes.length} Pending Quote{pendingQuotes.length > 1 ? 's' : ''}
                  </button>
                ) : null
              }
            />

            {/* TOP SECTION: Active & Pending Orders / Quotes */}
            {ordersSubTab === 'active' && (
            <div className="d-grid gap-3">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                <h5 className="fw-bold text-kpc-slate mb-0">
                  <i className="bi bi-hourglass-split text-kpc-amber me-2"></i>
                  Active &amp; Pending Orders ({activeOrders.length})
                </h5>
              </div>

              {activeOrders.length === 0 ? (
                <div className="kpc-card p-4 text-center text-muted">
                  No active orders in progress right now.
                  {pendingQuotes.length > 0
                    ? ' You have pending quotations ready for review under Quotations.'
                    : ' Submit a Pattern Inquiry or accept a Quotation to start fabrication.'}
                </div>
              ) : (
                activeOrders.map((ord) => {
                  const currentStage = ord.jobs?.[0]?.current_stage || ord.status;
                  const canCancelBeforeMachining =
                    ord.status !== 'CANCELLED' && PRE_MACHINING_STAGES.includes(currentStage);
                  const canConfirmDelivery = ['READY_FOR_DISPATCH', 'SHIPPED_IN_TRANSIT'].includes(ord.status);
                  const matchingInv = invoices.find((inv) => inv.order_id === ord.id);

                  return (
                    <div key={ord.id} className="kpc-card p-3 p-md-4">
                      <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
                        <div>
                          <span className="badge bg-kpc-slate me-2 fs-6 font-mono">{ord.order_number}</span>
                          <span className={`badge ${ord.payment_status === 'PAID' ? 'bg-success' : 'bg-warning text-dark'}`}>
                            Payment: {ord.payment_status}
                          </span>
                        </div>
                        <div className="text-end small font-mono">
                          <strong>Total (incl. GST):</strong> {formatINR(ord.total_amount_inr)} |{' '}
                          <strong>ETA:</strong> {ord.expected_delivery_date}
                        </div>
                      </div>

                      <SimpleCustomerOrderTracker order={ord} />

                      {ord.deliveries && ord.deliveries.length > 0 && (
                        <div className="alert alert-light border mt-3 mb-0 py-2 px-3 small d-flex flex-wrap justify-content-between align-items-center gap-2">
                          <div>
                            <i className="bi bi-truck text-kpc-cobalt me-1"></i>
                            <strong>Dispatch Challan {ord.deliveries[ord.deliveries.length - 1].challan_number}:</strong>{' '}
                            {ord.deliveries[ord.deliveries.length - 1].transporter_name}
                            {ord.deliveries[ord.deliveries.length - 1].vehicle_number
                              ? ` • Vehicle: ${ord.deliveries[ord.deliveries.length - 1].vehicle_number}`
                              : ''}
                            {ord.deliveries[ord.deliveries.length - 1].lr_number
                              ? ` • LR: ${ord.deliveries[ord.deliveries.length - 1].lr_number}`
                              : ''}
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-kpc-slate py-0"
                            onClick={() => setSelectedChallanOrder(ord)}
                          >
                            <i className="bi bi-printer me-1"></i>Delivery Challan
                          </button>
                        </div>
                      )}

                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3 pt-2 border-top">
                        <div className="small text-muted">
                          {!canCancelBeforeMachining && (
                            <span>
                              <i className="bi bi-shield-lock me-1"></i>
                              Machining started — cancellation requires Admin approval
                            </span>
                          )}
                        </div>
                        <div className="d-flex flex-wrap gap-2">
                          {ord.rfq_id && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-kpc-cobalt"
                              onClick={() => handleRepeatOrder(ord.rfq_id)}
                            >
                              <i className="bi bi-arrow-repeat me-1"></i>Repeat Order
                            </button>
                          )}
                          {matchingInv && (
                            <button
                              type="button"
                              className={`btn btn-sm ${
                                matchingInv.balance_due_inr > 0 ? 'btn-kpc-cobalt' : 'btn-outline-kpc-slate'
                              }`}
                              onClick={() => setSelectedInvoice(matchingInv)}
                            >
                              <i className="bi bi-printer me-1"></i>
                              {matchingInv.balance_due_inr > 0
                                ? `GST Invoice / Pay Balance (${formatINR(matchingInv.balance_due_inr)})`
                                : 'Download GST Bill'}
                            </button>
                          )}
                          {canConfirmDelivery && (
                            <button
                              type="button"
                              className="btn btn-sm btn-success fw-semibold"
                              onClick={() => handleConfirmDelivery(ord.id)}
                            >
                              <i className="bi bi-box-seam-check me-1"></i>Mark Delivered &amp; Accepted
                            </button>
                          )}
                          {canCancelBeforeMachining && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() => handleCancelOrder(ord.id)}
                            >
                              Cancel Order
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            )}

            {/* BOTTOM SECTION: Completed Orders & Past Records Ledger */}
            {ordersSubTab === 'completed' && (
            <div className="kpc-card p-3 p-md-4">
              <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
                <h5 className="fw-bold text-kpc-slate mb-0">
                  <i className="bi bi-check2-circle text-success me-2"></i>
                  Completed Orders &amp; Past Records ({completedOrders.length})
                </h5>
                <span className="small text-muted">Permanent order, GST billing &amp; repeat order ledger</span>
              </div>

              {completedOrders.length === 0 ? (
                <div className="text-muted small py-3 text-center">
                  No completed orders yet. Delivered &amp; accepted pattern orders appear here permanently.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Order #</th>
                        <th>Pattern Name</th>
                        <th>Specs</th>
                        <th>Total Paid</th>
                        <th>Completed</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completedOrders.map((ord) => {
                        const matchingInv = invoices.find((inv) => inv.order_id === ord.id);
                        const patternTitle = ord.items?.[0]?.item_name || ord.jobs?.[0]?.title || ord.order_number;
                        const materialSpec = ord.items?.[0]?.material || ord.jobs?.[0]?.material_preference || 'Custom Tooling';
                        const doneDate = ord.jobs?.[0]?.completed_at || ord.deliveries?.[0]?.delivered_date || ord.created_at;
                        return (
                          <tr key={ord.id}>
                            <td className="fw-bold text-kpc-slate font-mono text-nowrap">{ord.order_number}</td>
                            <td className="fw-semibold text-kpc-slate">{patternTitle}</td>
                            <td className="text-muted">
                              {materialSpec} &bull; Qty {ord.items?.[0]?.quantity || 1}
                            </td>
                            <td className="fw-bold font-mono text-kpc-slate text-nowrap">{formatINR(ord.total_amount_inr)}</td>
                            <td className="font-mono text-nowrap">{formatShortDate(doneDate)}</td>
                            <td>
                              <span className="badge bg-success font-mono">COMPLETED</span>
                            </td>
                            <td>
                              <div className="d-flex flex-wrap gap-1">
                                {matchingInv && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-kpc-slate py-0 px-2 text-nowrap"
                                    onClick={() => setSelectedInvoice(matchingInv)}
                                  >
                                    <i className="bi bi-printer me-1"></i>GST Bill
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm btn-kpc-amber py-0 px-2 text-nowrap"
                                  onClick={() => setTab('support')}
                                >
                                  <i className="bi bi-star-fill me-1"></i>Review
                                </button>
                                {ord.rfq_id && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2 text-nowrap"
                                    onClick={() => handleRepeatOrder(ord.rfq_id)}
                                  >
                                    <i className="bi bi-arrow-repeat me-1"></i>Repeat Order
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
            )}
          </div>
        );
      })()}

      {/* Engineering-Grade Custom RFQ Form + Spacious Full-Width List */}
      {tab === 'rfq' && (
        <div className="d-grid gap-4">
          <div>
            <form ref={rfqFormRef} noValidate onSubmit={handleSubmitRFQ} className="kpc-card p-3 p-md-4">
              <h5 className="fw-bold text-kpc-slate mb-3">
                <i className="bi bi-file-earmark-plus text-kpc-cobalt me-2"></i>Engineering-Grade Pattern RFQ
              </h5>
              <div className="mb-2 kpc-field-wrap">
                <label className="form-label small fw-semibold">Pattern / Component Title</label>
                <input
                  data-field="title"
                  type="text"
                  className={`form-control form-control-sm ${rfqErrors.title ? 'is-invalid' : ''}`}
                  placeholder="e.g. Heavy Duty Submersible Pump Bowl Pattern"
                  value={rfqForm.title}
                  onChange={(e) => {
                    setRfqForm({ ...rfqForm, title: e.target.value });
                    if (rfqErrors.title) setRfqErrors({});
                  }}
                  required
                />
                <FieldErrorBubble message={rfqErrors.title} />
              </div>

              <div className="row g-2 mb-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Pattern Type</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.pattern_type}
                    onChange={(e) => setRfqForm({ ...rfqForm, pattern_type: e.target.value })}
                  >
                    <option>Single Piece Pattern</option>
                    <option>Split Pattern</option>
                    <option>Match Plate Pattern</option>
                    <option>Cope &amp; Drag Pattern</option>
                    <option>Core Box Assembly</option>
                    <option>CNC Metallic Pattern</option>
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Pattern Material</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.material_preference}
                    onChange={(e) => setRfqForm({ ...rfqForm, material_preference: e.target.value })}
                  >
                    <option>Aluminium 6061</option>
                    <option>Seasoned Burma Teak</option>
                    <option>Cast Iron</option>
                    <option>Pine Wood</option>
                    <option>SG Iron / Tool Steel</option>
                    <option>Epoxy / Polyurethane Board</option>
                  </select>
                </div>
              </div>

              <div className="row g-2 mb-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Casting Alloy Target</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.casting_alloy}
                    onChange={(e) => {
                      const alloy = e.target.value;
                      const map = {
                        'Grey Cast Iron': '1.0%',
                        'SG / Ductile Iron': '1.2%',
                        'Aluminium Alloy': '1.3%',
                        'Cast Steel': '2.0%',
                        'Bronze / Gunmetal': '1.5%',
                      };
                      setRfqForm((prev) => ({
                        ...prev,
                        casting_alloy: alloy,
                        shrinkage_allowance: map[alloy] || prev.shrinkage_allowance,
                      }));
                    }}
                  >
                    <option value="Grey Cast Iron">Grey Cast Iron</option>
                    <option value="SG / Ductile Iron">SG / Ductile Iron</option>
                    <option value="Aluminium Alloy">Aluminium Alloy</option>
                    <option value="Cast Steel">Cast Steel</option>
                    <option value="Bronze / Gunmetal">Bronze / Gunmetal</option>
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Shrinkage Allowance</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.shrinkage_allowance}
                    onChange={(e) => setRfqForm({ ...rfqForm, shrinkage_allowance: e.target.value })}
                  >
                    <option value="1.0%">1.0% (Grey Cast Iron)</option>
                    <option value="1.2%">1.2% (SG / Ductile Iron)</option>
                    <option value="1.3%">1.3% (Aluminium Alloy)</option>
                    <option value="1.5%">1.5% (Bronze / Gunmetal)</option>
                    <option value="2.0%">2.0% (Cast Steel)</option>
                    <option value="Custom">Custom Allowance</option>
                  </select>
                </div>
              </div>

              {rfqForm.shrinkage_allowance === 'Custom' && (
                <div className="mb-2 kpc-field-wrap">
                  <input
                    data-field="custom_shrinkage"
                    type="text"
                    className={`form-control form-control-sm font-mono ${rfqErrors.custom_shrinkage ? 'is-invalid' : ''}`}
                    placeholder="Specify custom shrinkage % (e.g. 1.25%)"
                    value={rfqForm.custom_shrinkage}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, custom_shrinkage: e.target.value });
                      if (rfqErrors.custom_shrinkage) setRfqErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={rfqErrors.custom_shrinkage} />
                </div>
              )}

              <div className="row g-2 mb-2">
                <div className="col-4">
                  <label className="form-label small fw-semibold">Draft Angle</label>
                  <select
                    className="form-select form-select-sm font-mono"
                    value={rfqForm.draft_angle}
                    onChange={(e) => setRfqForm({ ...rfqForm, draft_angle: e.target.value })}
                  >
                    <option value="1°">1°</option>
                    <option value="1.5°">1.5°</option>
                    <option value="2°">2°</option>
                    <option value="3°">3°</option>
                  </select>
                </div>
                <div className="col-4">
                  <label className="form-label small fw-semibold">Tolerance</label>
                  <select
                    className="form-select form-select-sm font-mono"
                    value={rfqForm.tolerance_spec}
                    onChange={(e) => setRfqForm({ ...rfqForm, tolerance_spec: e.target.value })}
                  >
                    <option value="±0.05 mm CNC">±0.05 mm CNC</option>
                    <option value="±0.10 mm">±0.10 mm</option>
                    <option value="±0.50 mm Wood">±0.50 mm Wood</option>
                  </select>
                </div>
                <div className="col-4">
                  <label className="form-label small fw-semibold">Core Box?</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.core_box_required ? 'yes' : 'no'}
                    onChange={(e) =>
                      setRfqForm({
                        ...rfqForm,
                        core_box_required: e.target.value === 'yes',
                        core_boxes_count: e.target.value === 'yes' ? Math.max(1, rfqForm.core_boxes_count) : 0,
                      })
                    }
                  >
                    <option value="yes">Yes (Required)</option>
                    <option value="no">No</option>
                  </select>
                </div>
              </div>

              <div className="row g-2 mb-2">
                <div className="col-4 kpc-field-wrap">
                  <label className="form-label small">Length (mm)</label>
                  <input
                    data-field="length_mm"
                    type="number"
                    className={`form-control form-control-sm font-mono ${rfqErrors.length_mm ? 'is-invalid' : ''}`}
                    value={rfqForm.length_mm}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, length_mm: e.target.value });
                      if (rfqErrors.length_mm) setRfqErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={rfqErrors.length_mm} />
                </div>
                <div className="col-4 kpc-field-wrap">
                  <label className="form-label small">Width (mm)</label>
                  <input
                    data-field="width_mm"
                    type="number"
                    className={`form-control form-control-sm font-mono ${rfqErrors.width_mm ? 'is-invalid' : ''}`}
                    value={rfqForm.width_mm}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, width_mm: e.target.value });
                      if (rfqErrors.width_mm) setRfqErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={rfqErrors.width_mm} />
                </div>
                <div className="col-4 kpc-field-wrap">
                  <label className="form-label small">Height (mm)</label>
                  <input
                    data-field="height_mm"
                    type="number"
                    className={`form-control form-control-sm font-mono ${rfqErrors.height_mm ? 'is-invalid' : ''}`}
                    value={rfqForm.height_mm}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, height_mm: e.target.value });
                      if (rfqErrors.height_mm) setRfqErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={rfqErrors.height_mm} />
                </div>
              </div>

              <div className="row g-2 mb-2">
                <div className="col-4">
                  <label className="form-label small">Complexity</label>
                  <select
                    className="form-select form-select-sm"
                    value={rfqForm.complexity}
                    onChange={(e) => setRfqForm({ ...rfqForm, complexity: e.target.value })}
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
                <div className="col-4">
                  <label className="form-label small">Core Boxes</label>
                  <input
                    type="number"
                    min="0"
                    className="form-control form-control-sm font-mono"
                    value={rfqForm.core_boxes_count}
                    onChange={(e) => setRfqForm({ ...rfqForm, core_boxes_count: e.target.value })}
                  />
                </div>
                <div className="col-4 kpc-field-wrap">
                  <label className="form-label small">Quantity</label>
                  <input
                    data-field="quantity"
                    type="number"
                    min="1"
                    className={`form-control form-control-sm font-mono ${rfqErrors.quantity ? 'is-invalid' : ''}`}
                    value={rfqForm.quantity}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, quantity: e.target.value });
                      if (rfqErrors.quantity) setRfqErrors({});
                    }}
                  />
                  <FieldErrorBubble message={rfqErrors.quantity} />
                </div>
              </div>

              <div className="mb-2">
                <label className="form-label small fw-semibold">
                  Upload CAD / Blueprint (Max 10 MB/file: .step, .stl, .dwg, .pdf, .png, .svg)
                </label>
                <input
                  type="file"
                  multiple
                  accept=".step,.stp,.stl,.dwg,.dxf,.pdf,.png,.jpg,.jpeg,.svg"
                  className="form-control form-control-sm"
                  onChange={(e) => {
                    try {
                      setCadError('');
                      setCadFiles(validateCadFiles(e.target.files));
                    } catch (err) {
                      setCadError(err.message);
                      setCadFiles([]);
                      e.target.value = '';
                    }
                  }}
                />
                {cadError && <div className="alert alert-danger py-1 px-2 mt-1 mb-0 small">{cadError}</div>}
                <div className="mt-2 kpc-field-wrap">
                  <label className="form-label small text-muted mb-1">
                    Large 3D Assembly (&gt;10 MB)? Paste Google Drive / OneDrive / WeTransfer CAD Link
                  </label>
                  <input
                    data-field="external_cad_url"
                    type="url"
                    className={`form-control form-control-sm ${rfqErrors.external_cad_url ? 'is-invalid' : ''}`}
                    value={rfqForm.external_cad_url}
                    onChange={(e) => {
                      setRfqForm({ ...rfqForm, external_cad_url: e.target.value });
                      if (rfqErrors.external_cad_url) setRfqErrors({});
                    }}
                    placeholder="https://drive.google.com/..."
                  />
                  <FieldErrorBubble message={rfqErrors.external_cad_url} />
                </div>
              </div>

              <div className="mb-3">
                <label className="form-label small">Gating / Riser / Parting Line Notes</label>
                <textarea
                  rows="2"
                  className="form-control form-control-sm"
                  value={rfqForm.notes}
                  onChange={(e) => setRfqForm({ ...rfqForm, notes: e.target.value })}
                  placeholder="Specify parting line plane, runner/riser layout, or moulding machine bolster..."
                ></textarea>
              </div>
              <button type="submit" className="btn btn-kpc-cobalt w-100 fw-semibold">
                <i className="bi bi-send-check me-1"></i>Submit Engineering RFQ &amp; Notify Admin
              </button>
            </form>
          </div>

          <div>
            <div className="kpc-card p-3 p-md-4">
              <h6 className="fw-bold text-kpc-slate border-bottom pb-2">My Submitted RFQs ({rfqs.length})</h6>
              {rfqs.length === 0 ? (
                <div className="p-4 text-center text-muted small bg-light border rounded mt-2">
                  No pattern inquiries submitted yet. Submit this CAD inquiry form or select a pattern from the catalogue.
                </div>
              ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover align-middle small">
                  <thead className="table-light">
                    <tr>
                      <th style={{ minWidth: '125px' }}>RFQ #</th>
                      <th style={{ minWidth: '280px' }}>Component &amp; Foundry Specs</th>
                      <th style={{ minWidth: '140px' }}>Dimensions</th>
                      <th style={{ minWidth: '140px' }}>CAD / Drawing</th>
                      <th style={{ minWidth: '210px' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rfqs.map((r) => (
                      <tr key={r.id}>
                        <td className="fw-bold text-kpc-slate font-mono">{r.rfq_number}</td>
                        <td>
                          <div className="fw-semibold">{r.title}</div>
                          <div className="text-muted">
                            {r.material_preference} | {r.casting_alloy || 'Grey Cast Iron'}
                          </div>
                          <div className="font-mono text-muted" style={{ fontSize: '0.72rem' }}>
                            Shrinkage: {r.shrinkage_allowance || '1.0%'} | Draft: {r.draft_angle || '1.5°'} | Tol: {r.tolerance_spec} | Core Box: {r.core_box_required ? 'Yes' : 'No'}
                          </div>
                        </td>
                        <td className="font-mono">{r.length_mm}x{r.width_mm}x{r.height_mm} mm</td>
                        <td>
                          {r.documents.length > 0 &&
                            r.documents.map((d) => (
                              <button
                                key={d.id}
                                className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2 me-1 mb-1 font-mono"
                                onClick={() => setPreviewDoc({ doc: d, title: r.title })}
                              >
                                <i className="bi bi-eye me-1"></i>{d.file_name}
                              </button>
                            ))}
                          {r.external_cad_url && (
                            <a
                              href={r.external_cad_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-sm btn-outline-primary py-0 px-2 me-1 mb-1 font-mono"
                            >
                              <i className="bi bi-cloud-arrow-down me-1"></i>Cloud CAD
                            </a>
                          )}
                          {r.documents.length === 0 && !r.external_cad_url && 'None'}
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-1 flex-wrap">
                            <span className="badge bg-kpc-slate font-mono">{r.status}</span>
                            {r.order_type && (
                              <span className="badge bg-light text-dark border font-mono">
                                {r.order_type === 'STANDARD' ? 'Standard' : 'Custom CAD'}
                              </span>
                            )}
                            {!['ACCEPTED', 'IN_PRODUCTION', 'CANCELLED', 'CLOSED'].includes(r.status) && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger py-0 px-2"
                                onClick={() => handleCancelRfq(r.id)}
                              >
                                Cancel
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2"
                              onClick={() => handleRepeatOrder(r.id)}
                              title="Clone geometry & CAD into a new RFQ"
                            >
                              <i className="bi bi-arrow-repeat me-1"></i>Repeat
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
        </div>
      )}

      {/* My Submitted Pattern Inquiries & Official Quotations */}
      {tab === 'quotes' && (
        <div className="d-grid gap-3">
          <SubTabBar
            tabs={[
              { key: 'quotes', label: 'Official Quotations Received', icon: 'bi-file-earmark-check', badge: quotes.length },
              { key: 'inquiries', label: 'My Submitted Inquiries', icon: 'bi-send-check', badge: rfqs.length },
            ]}
            activeKey={quotesSubTab}
            onChange={setQuotesSubTab}
            rightSlot={
              <button
                type="button"
                className="btn btn-sm btn-kpc-amber fw-semibold"
                onClick={() => setTab('rfq')}
              >
                <i className="bi bi-plus-circle me-1"></i>New Custom CAD Inquiry
              </button>
            }
          />

          {quotesSubTab === 'inquiries' && (
          <div className="kpc-card p-3 p-md-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
              <h6 className="fw-bold text-kpc-slate mb-0">
                <i className="bi bi-send-check text-kpc-cobalt me-2"></i>
                My Submitted Pattern Inquiries ({rfqs.length})
              </h6>
            </div>
            {rfqs.length === 0 ? (
              <div className="p-4 text-center text-muted small bg-light border rounded">
                No pattern inquiries submitted yet. Browse the Pattern Catalogue or submit a Custom CAD Inquiry to request a quote.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover align-middle small mb-0">
                  <thead className="table-light">
                    <tr>
                      <th>Inquiry #</th>
                      <th>Pattern &amp; Material</th>
                      <th>Size / Qty</th>
                      <th>CAD / Drawing</th>
                      <th>Status &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rfqs.map((r) => (
                      <tr key={r.id}>
                        <td className="fw-bold text-kpc-slate font-mono text-nowrap">{r.rfq_number}</td>
                        <td>
                          <div className="fw-semibold">{r.title}</div>
                          <div className="text-muted">
                            {r.material_preference} &bull; {r.pattern_type}
                          </div>
                        </td>
                        <td className="font-mono text-nowrap">
                          {r.length_mm}x{r.width_mm}x{r.height_mm} mm &bull; Qty {r.quantity}
                        </td>
                        <td>
                          {r.documents.length > 0 &&
                            r.documents.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2 me-1 mb-1 font-mono text-nowrap"
                                onClick={() => setPreviewDoc({ doc: d, title: r.title })}
                              >
                                <i className="bi bi-eye me-1"></i>{d.file_name}
                              </button>
                            ))}
                          {r.external_cad_url && (
                            <a
                              href={r.external_cad_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-sm btn-outline-primary py-0 px-2 me-1 mb-1 font-mono text-nowrap"
                            >
                              <i className="bi bi-cloud-arrow-down me-1"></i>Cloud CAD
                            </a>
                          )}
                          {r.documents.length === 0 && !r.external_cad_url && <span className="text-muted">Standard Spec</span>}
                        </td>
                        <td>
                          <div className="d-flex align-items-center gap-1 flex-wrap">
                            <span className="badge bg-kpc-slate font-mono">{r.status}</span>
                            {r.order_type && (
                              <span className="badge bg-light text-dark border font-mono">
                                {r.order_type === 'STANDARD' ? 'Standard' : 'Custom CAD'}
                              </span>
                            )}
                            {!['ACCEPTED', 'IN_PRODUCTION', 'CANCELLED', 'CLOSED', 'CONVERTED_TO_ORDER'].includes(r.status) && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger py-0 px-2 text-nowrap"
                                onClick={() => handleCancelRfq(r.id)}
                              >
                                Cancel
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2 text-nowrap"
                              onClick={() => handleRepeatOrder(r.id)}
                            >
                              <i className="bi bi-arrow-repeat me-1"></i>Repeat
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
          )}

          {quotesSubTab === 'quotes' && (
          <div className="d-grid gap-3">
            <h6 className="fw-bold text-kpc-slate mb-0">
              <i className="bi bi-file-earmark-check text-kpc-amber me-2"></i>
              Official Quotations Received ({quotes.length})
            </h6>
          {quotes.length === 0 ? (
            <div className="kpc-card p-4 text-center text-muted small">
              No official quotations issued yet. Once Kaushik Mistry reviews your inquiry above, your GST Quotation will appear here.
            </div>
          ) : (
            quotes.map((q) => (
              <div key={q.id} className="kpc-card p-3">
                <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-2">
                  <div>
                    <span className="badge bg-kpc-slate me-2 font-mono">{q.quote_number}</span>
                    {q.revision_number > 1 && (
                      <span className="badge bg-info text-dark me-2 font-mono">REV {q.revision_number}</span>
                    )}
                    <strong>{q.rfq_title || q.rfq_number}</strong>
                    <span className="badge bg-kpc-cobalt ms-2 font-mono">{q.status}</span>
                  </div>
                  <div className="small text-muted font-mono">
                    Lead Time: <strong>{q.lead_time_days} days</strong> | Valid: {q.validity_days} days
                  </div>
                </div>
                <div className="table-responsive">
                <table className="table table-sm table-bordered small mb-2">
                  <thead className="table-light">
                    <tr>
                      <th>Description (HSN)</th>
                      <th>Qty</th>
                      <th className="text-end">Unit Price</th>
                      <th className="text-end">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.items.map((it) => (
                      <tr key={it.id}>
                        <td>{it.description} (HSN {it.hsn_code})</td>
                        <td className="font-mono">{it.quantity} {it.unit}</td>
                        <td className="text-end font-mono">{formatINR(it.unit_price_inr)}</td>
                        <td className="text-end font-mono">{formatINR(it.line_total_inr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div className="small">
                    Subtotal: <strong className="font-mono">{formatINR(q.subtotal_inr)}</strong> +{' '}
                    {q.tax_type === 'INTER_STATE_IGST' || Number(q.igst_inr || 0) > 0 ? (
                      <>
                        IGST (18%): <strong className="font-mono">{formatINR(q.igst_inr)}</strong>
                      </>
                    ) : (
                      <>
                        CGST (9%) + SGST (9%):{' '}
                        <strong className="font-mono">{formatINR(Number(q.cgst_inr || 0) + Number(q.sgst_inr || 0))}</strong>
                      </>
                    )}{' '}
                    ={' '}
                    <span className="fw-bold text-kpc-slate font-mono fs-6">{formatINR(q.total_inr)}</span>
                    <div className="font-mono text-muted" style={{ fontSize: '0.76rem' }}>
                      Place of Supply: {q.place_of_supply_state || 'Gujarat'} ({q.place_of_supply_code || '24'}) | HSN 8480
                    </div>
                    <div className="text-muted">{q.remarks}</div>
                    {q.customer_feedback && (
                      <div className="text-kpc-amber mt-1">
                        <strong>Negotiation Note:</strong> {q.customer_feedback}
                        {q.target_price_inr ? ` (Target Subtotal: ${formatINR(q.target_price_inr)})` : ''}
                      </div>
                    )}
                  </div>
                  <div className="d-flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-kpc-slate"
                      onClick={() => setSelectedQuotePrint(q)}
                    >
                      <i className="bi bi-printer me-1"></i>View / Print A4 Quote
                    </button>
                    {q.status === 'SENT' && (
                      <>
                        <button
                          className="btn btn-sm btn-success"
                          onClick={() => openAcceptQuoteModal(q)}
                        >
                          <i className="bi bi-check2-circle me-1"></i>Accept &amp; Confirm Order
                        </button>
                        <button
                          className="btn btn-sm btn-kpc-amber"
                          onClick={() => {
                            setNegModal(q);
                            setNegForm({ target_price_inr: Math.round(q.subtotal_inr * 0.92), feedback: '' });
                          }}
                        >
                          <i className="bi bi-chat-square-text me-1"></i>Request Modification / Negotiate
                        </button>
                        <button
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => handleQuoteDecision(q.id, 'REJECT', 'Declined by buyer')}
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
          </div>
          )}
        </div>
      )}

      {/* GST Invoices */}
      {tab === 'invoices' && (
        <div className="kpc-card p-3">
          <h6 className="fw-bold text-kpc-slate border-bottom pb-2">GST Tax Invoices &amp; Payments</h6>
          {invoices.length === 0 ? (
            <div className="p-4 text-center text-muted small bg-light border rounded mt-2">
              No GST Tax Invoices issued yet. Accepting a quotation generates your official HSN 8480 GST Invoice automatically.
            </div>
          ) : (
          <div className="table-responsive">
            <table className="table table-sm table-hover align-middle small">
              <thead className="table-light">
                <tr>
                  <th>Invoice #</th>
                  <th>Order #</th>
                  <th>Subtotal</th>
                  <th>Total (incl. 18% GST)</th>
                  <th>Balance Due</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="fw-bold text-kpc-slate font-mono">{inv.invoice_number}</td>
                    <td className="font-mono">{inv.order_number}</td>
                    <td className="font-mono">{formatINR(inv.subtotal_inr)}</td>
                    <td className="fw-semibold font-mono">{formatINR(inv.total_amount_inr)}</td>
                    <td className="text-kpc-amber fw-bold font-mono">{formatINR(inv.balance_due_inr)}</td>
                    <td>
                      <span className={`badge ${inv.status === 'PAID' ? 'bg-success' : 'bg-warning text-dark'}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td>
                      <button
                        className="btn btn-sm btn-kpc-slate"
                        onClick={() => setSelectedInvoice(inv)}
                      >
                        <i className="bi bi-printer me-1"></i>View / Pay / Print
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

      {/* Business Profile & Password */}
      {tab === 'profile' && (
        <div className="row g-4">
          <div className="col-lg-7">
            <form ref={profileFormRef} noValidate onSubmit={handleSaveProfile} className="kpc-card p-4 h-100">
              <h5 className="fw-bold text-kpc-slate mb-3">Personal &amp; GSTIN Billing Profile</h5>
              <div className="row g-2">
                <div className="col-md-6 kpc-field-wrap">
                  <label className="form-label small fw-semibold">Full Name *</label>
                  <input
                    data-field="full_name"
                    type="text"
                    className={`form-control form-control-sm ${profileErrors.full_name ? 'is-invalid' : ''}`}
                    value={profileForm.full_name}
                    onChange={(e) => {
                      setProfileForm({ ...profileForm, full_name: e.target.value });
                      if (profileErrors.full_name) setProfileErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={profileErrors.full_name} />
                </div>
                <div className="col-md-6 kpc-field-wrap">
                  <label className="form-label small fw-semibold">Mobile Phone</label>
                  <input
                    data-field="phone"
                    type="tel"
                    inputMode="numeric"
                    className={`form-control form-control-sm font-mono ${profileErrors.phone ? 'is-invalid' : ''}`}
                    placeholder="e.g. 8128884549"
                    value={profileForm.phone}
                    onChange={(e) => {
                      setProfileForm({ ...profileForm, phone: sanitizeMobileDigits(e.target.value) });
                      if (profileErrors.phone) setProfileErrors({});
                    }}
                  />
                  <FieldErrorBubble message={profileErrors.phone} />
                </div>
                <div className="col-md-6 kpc-field-wrap">
                  <label className="form-label small fw-semibold">Company Name</label>
                  <input
                    data-field="company_name"
                    type="text"
                    className={`form-control form-control-sm ${profileErrors.company_name ? 'is-invalid' : ''}`}
                    value={profileForm.company_name}
                    onChange={(e) => {
                      setProfileForm({ ...profileForm, company_name: e.target.value });
                      if (profileErrors.company_name) setProfileErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={profileErrors.company_name} />
                </div>
                <div className="col-md-6 kpc-field-wrap">
                  <label className="form-label small fw-semibold">GSTIN (Optional for Unregistered B2B)</label>
                  <input
                    data-field="gstin"
                    type="text"
                    maxLength={15}
                    className={`form-control form-control-sm font-mono ${profileErrors.gstin ? 'is-invalid' : ''}`}
                    placeholder="e.g. 24ABCDE1234F1Z5"
                    value={profileForm.gstin}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      const pos = resolvePlaceOfSupplyClient(
                        val,
                        profileForm.place_of_supply_code,
                        profileForm.place_of_supply_state
                      );
                      setProfileForm({
                        ...profileForm,
                        gstin: val,
                        place_of_supply_code: pos.code,
                        place_of_supply_state: pos.name,
                        state: pos.name,
                      });
                      if (profileErrors.gstin) setProfileErrors({});
                    }}
                  />
                  <FieldErrorBubble message={profileErrors.gstin} />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Place of Supply (State)</label>
                  <select
                    className="form-select form-select-sm"
                    value={profileForm.place_of_supply_code}
                    onChange={(e) => {
                      const st = INDIAN_STATES.find((s) => s.code === e.target.value) || {
                        code: '24',
                        name: 'Gujarat',
                      };
                      setProfileForm({
                        ...profileForm,
                        place_of_supply_code: st.code,
                        place_of_supply_state: st.name,
                        state: st.name,
                      });
                    }}
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st.code} value={st.code}>
                        {st.code} — {st.name}
                      </option>
                    ))}
                  </select>
                  <div className="small font-mono text-muted mt-1">
                    Tax Regime:{' '}
                    {profileForm.place_of_supply_code === '24'
                      ? 'Intra-State Gujarat (CGST 9% + SGST 9%)'
                      : 'Inter-State Supply (IGST 18%)'}
                  </div>
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Industry Type</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={profileForm.industry_type}
                    onChange={(e) => setProfileForm({ ...profileForm, industry_type: e.target.value })}
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Contact Person</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={profileForm.contact_person}
                    onChange={(e) => setProfileForm({ ...profileForm, contact_person: e.target.value })}
                  />
                </div>
                <div className="col-12">
                  <label className="form-label small fw-semibold">Billing Address</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={profileForm.billing_address}
                    onChange={(e) => setProfileForm({ ...profileForm, billing_address: e.target.value })}
                  />
                </div>
                <div className="col-12">
                  <label className="form-label small fw-semibold">Shipping / Foundry Gate Address</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={profileForm.shipping_address}
                    onChange={(e) => setProfileForm({ ...profileForm, shipping_address: e.target.value })}
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-sm btn-kpc-slate mt-3">
                Save Business Profile
              </button>
            </form>
          </div>
          <div className="col-lg-5">
            <ChangePasswordCard compact />
          </div>
        </div>
      )}

      {/* Support & Reviews */}
      {tab === 'support' && (
        <div className="d-grid gap-3">
          <SubTabBar
            tabs={[
              {
                key: 'tickets',
                label: 'Support & QA Tickets',
                icon: 'bi-headset',
                badge: complaints.length + inquiries.length,
              },
              { key: 'review', label: 'Write Pattern Review', icon: 'bi-star-fill' },
            ]}
            activeKey={supportSubTab}
            onChange={setSupportSubTab}
          />

          {supportSubTab === 'tickets' && (
          <div className="row g-4">
            <div className="col-lg-5">
              <form ref={compFormRef} noValidate onSubmit={handleComplaintSubmit} className="kpc-card p-3 h-100">
                <h6 className="fw-bold text-kpc-slate">Raise Order Complaint / QA Ticket</h6>
                <div className="mb-2">
                  <select
                    className="form-select form-select-sm"
                    value={compForm.order_id}
                    onChange={(e) => setCompForm({ ...compForm, order_id: e.target.value })}
                  >
                    <option value="">General / No Specific Order</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_number}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mb-2 kpc-field-wrap">
                  <input
                    data-field="subject"
                    type="text"
                    className={`form-control form-control-sm ${compErrors.subject ? 'is-invalid' : ''}`}
                    placeholder="Subject"
                    value={compForm.subject}
                    onChange={(e) => {
                      setCompForm({ ...compForm, subject: e.target.value });
                      if (compErrors.subject) setCompErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={compErrors.subject} />
                </div>
                <div className="mb-2 kpc-field-wrap">
                  <textarea
                    data-field="description"
                    rows="3"
                    className={`form-control form-control-sm ${compErrors.description ? 'is-invalid' : ''}`}
                    placeholder="Describe issue..."
                    value={compForm.description}
                    onChange={(e) => {
                      setCompForm({ ...compForm, description: e.target.value });
                      if (compErrors.description) setCompErrors({});
                    }}
                    required
                  ></textarea>
                  <FieldErrorBubble message={compErrors.description} />
                </div>
                <button type="submit" className="btn btn-sm btn-kpc-slate">
                  Submit Ticket
                </button>
              </form>
            </div>
            <div className="col-lg-7">
              <div className="kpc-card p-3 h-100">
                <h6 className="fw-bold text-kpc-slate mb-2">
                  My Tickets &amp; Inquiries ({complaints.length + inquiries.length})
                </h6>
                {complaints.length === 0 && inquiries.length === 0 && (
                  <div className="text-muted small py-3 text-center bg-light border rounded mt-2">
                    No support tickets or general inquiries raised yet.
                  </div>
                )}
                <div className="d-grid gap-2">
                  {complaints.map((c) => (
                    <div key={`comp-${c.id}`} className="border rounded p-2 bg-white small">
                      <div className="d-flex justify-content-between align-items-center gap-2">
                        <strong>{c.subject}</strong>
                        <span className={`badge font-mono ${c.status === 'RESOLVED' ? 'bg-success' : 'bg-kpc-cobalt'}`}>
                          {c.status}
                        </span>
                      </div>
                      <div className="text-muted mt-1">{c.description}</div>
                      {c.resolution && (
                        <div className="mt-2 p-2 rounded bg-success bg-opacity-10 border border-success text-success">
                          <strong><i className="bi bi-check2-circle me-1"></i>KPC Resolution:</strong> {c.resolution}
                        </div>
                      )}
                    </div>
                  ))}
                  {inquiries.map((i) => (
                    <div key={`inq-${i.id}`} className="border rounded p-2 bg-white small">
                      <div className="d-flex justify-content-between align-items-center gap-2">
                        <strong>Inquiry: {i.subject}</strong>
                        <span className={`badge font-mono ${i.status === 'RESOLVED' ? 'bg-success' : i.status === 'RESPONDED' ? 'bg-kpc-cobalt' : 'bg-secondary'}`}>
                          {i.status}
                        </span>
                      </div>
                      <div className="text-muted mt-1">{i.message}</div>
                      {i.admin_reply && (
                        <div className="mt-2 p-2 rounded bg-light border text-kpc-slate">
                          <strong><i className="bi bi-chat-left-text me-1 text-kpc-cobalt"></i>KPC Reply:</strong> {i.admin_reply}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          )}

          {supportSubTab === 'review' && (
          <div className="row g-4">
            <div className="col-lg-8">
              <form ref={reviewFormRef} noValidate onSubmit={handleReviewSubmit} className="kpc-card p-3 p-md-4">
                <h6 className="fw-bold text-kpc-slate mb-3">Publish Verified Pattern Review</h6>
                <div className="mb-2 kpc-field-wrap">
                  <label className="form-label small">Product</label>
                  <select
                    data-field="product_id"
                    className={`form-select form-select-sm ${reviewErrors.product_id ? 'is-invalid' : ''}`}
                    value={reviewForm.product_id}
                    onChange={(e) => {
                      setReviewForm({ ...reviewForm, product_id: e.target.value });
                      if (reviewErrors.product_id) setReviewErrors({});
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <FieldErrorBubble message={reviewErrors.product_id} />
                </div>
                <div className="mb-2 kpc-field-wrap">
                  <label className="form-label small">Rating (1-5)</label>
                  <select
                    data-field="rating"
                    className={`form-select form-select-sm ${reviewErrors.rating ? 'is-invalid' : ''}`}
                    value={reviewForm.rating}
                    onChange={(e) => {
                      setReviewForm({ ...reviewForm, rating: e.target.value });
                      if (reviewErrors.rating) setReviewErrors({});
                    }}
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} Stars
                      </option>
                    ))}
                  </select>
                  <FieldErrorBubble message={reviewErrors.rating} />
                </div>
                <div className="mb-2 kpc-field-wrap">
                  <input
                    data-field="title"
                    type="text"
                    className={`form-control form-control-sm ${reviewErrors.title ? 'is-invalid' : ''}`}
                    placeholder="Review Headline"
                    value={reviewForm.title}
                    onChange={(e) => {
                      setReviewForm({ ...reviewForm, title: e.target.value });
                      if (reviewErrors.title) setReviewErrors({});
                    }}
                    required
                  />
                  <FieldErrorBubble message={reviewErrors.title} />
                </div>
                <div className="mb-2 kpc-field-wrap">
                  <textarea
                    data-field="comment"
                    rows="3"
                    className={`form-control form-control-sm ${reviewErrors.comment ? 'is-invalid' : ''}`}
                    placeholder="Share casting dimensional performance & finish quality..."
                    value={reviewForm.comment}
                    onChange={(e) => {
                      setReviewForm({ ...reviewForm, comment: e.target.value });
                      if (reviewErrors.comment) setReviewErrors({});
                    }}
                    required
                  ></textarea>
                  <FieldErrorBubble message={reviewErrors.comment} />
                </div>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt">
                  Submit Verified Review
                </button>
              </form>
            </div>
          </div>
          )}
        </div>
      )}

      <InvoiceModal
        invoice={selectedInvoice}
        quotation={selectedQuotePrint}
        companyInfo={companyInfo}
        canPay={Boolean(selectedInvoice)}
        onClose={() => {
          setSelectedInvoice(null);
          setSelectedQuotePrint(null);
        }}
        onPaid={() => {
          setSelectedInvoice(null);
          loadAll();
        }}
      />

      {selectedChallanOrder && (
        <ChallanModal
          order={selectedChallanOrder}
          companyInfo={companyInfo}
          onClose={() => setSelectedChallanOrder(null)}
        />
      )}

      {previewDoc && (
        <CADPreviewModal
          doc={previewDoc.doc}
          rfqTitle={previewDoc.title}
          onClose={() => setPreviewDoc(null)}
        />
      )}

      {/* Accept Quotation & Confirm Pattern Order Modal */}
      {acceptModalQuote && (() => {
        const liveGst = computeGstSplit(acceptModalQuote.subtotal_inr, acceptForm.place_of_supply_code);
        const gstinValid = isValidGSTIN(acceptForm.billing_gstin);
        return (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)' }}>
          <div className="modal-dialog modal-lg modal-dialog-centered">
            <form
              ref={acceptFormRef}
              noValidate
              className="modal-content"
              onSubmit={(e) => {
                e.preventDefault();
                const advVal = String(acceptForm.advance_amount_inr || '').trim();
                const advErr = advVal !== ''
                  ? validateNumberRange(advVal, 'Advance Amount Paid', { min: 0, max: Number(liveGst.total_inr || 0) + 0.01 })
                  : null;
                const firstErr = findFirstFieldError(
                  [
                    { field: 'advance_amount_inr', error: advErr },
                    { field: 'billing_gstin', error: !gstinValid ? 'Please enter a valid 15-character Indian GSTIN or leave it blank.' : null },
                    { field: 'shipping_address', error: validateMinLength(acceptForm.shipping_address, 4, 'Delivery Factory / Dispatch Address') },
                  ],
                  acceptFormRef
                );
                if (firstErr) {
                  setAcceptErrors({ [firstErr.field]: firstErr.message });
                  return;
                }
                setAcceptErrors({});
                handleQuoteDecision(acceptModalQuote.id, 'ACCEPT', 'Accepted & Advance Confirmed', null, {
                  advance_payment_mode: acceptForm.advance_payment_mode,
                  advance_utr_ref: acceptForm.advance_utr_ref,
                  advance_amount_inr:
                    Number(acceptForm.advance_amount_inr) > 0 ? Number(acceptForm.advance_amount_inr) : null,
                  billing_gstin: acceptForm.billing_gstin,
                  place_of_supply_code: acceptForm.place_of_supply_code,
                  place_of_supply_state: acceptForm.place_of_supply_state,
                  shipping_address: acceptForm.shipping_address,
                  delivery_notes: acceptForm.delivery_notes,
                });
              }}
            >
              <div className="modal-header bg-success text-white">
                <h5 className="modal-title fw-bold mb-0">
                  Accept Quotation &amp; Confirm Order — <span className="font-mono">{acceptModalQuote.quote_number}</span>
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setAcceptModalQuote(null)}
                ></button>
              </div>
              <div className="modal-body">
                <div className="alert alert-light border small mb-3">
                  <div>
                    <strong>Taxable Subtotal:</strong>{' '}
                    <span className="font-mono">{formatINR(acceptModalQuote.subtotal_inr)}</span> |{' '}
                    {liveGst.tax_type === 'INTER_STATE_IGST' ? (
                      <>
                        <strong>IGST (18%):</strong>{' '}
                        <span className="font-mono">{formatINR(liveGst.igst_inr)}</span>
                      </>
                    ) : (
                      <>
                        <strong>CGST (9%) + SGST (9%):</strong>{' '}
                        <span className="font-mono">{formatINR(liveGst.cgst_inr)} + {formatINR(liveGst.sgst_inr)}</span>
                      </>
                    )}{' '}
                    | <strong>Grand Total:</strong>{' '}
                    <span className="font-mono fw-bold text-kpc-slate">{formatINR(liveGst.total_inr)}</span>
                  </div>
                  <div className="text-muted mt-1">
                    <strong>Place of Supply:</strong> {liveGst.place_of_supply_state} ({liveGst.place_of_supply_code}) |{' '}
                    <strong>Terms:</strong> {acceptModalQuote.payment_terms} | <strong>Lead Time:</strong> {acceptModalQuote.lead_time_days} Days
                  </div>
                </div>

                <div className="row g-3">
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold">Advance Payment Mode</label>
                    <select
                      className="form-select form-select-sm"
                      value={acceptForm.advance_payment_mode}
                      onChange={(e) => setAcceptForm({ ...acceptForm, advance_payment_mode: e.target.value })}
                    >
                      <option>UPI / QR</option>
                      <option>NEFT / RTGS Bank Transfer</option>
                      <option>IMPS / Cheque</option>
                      <option>Proforma Confirmed (UTR Later)</option>
                    </select>
                  </div>
                  <div className="col-md-4 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Advance Amount Paid (INR)</label>
                    <input
                      data-field="advance_amount_inr"
                      type="number"
                      min="0"
                      step="0.01"
                      className={`form-control form-control-sm font-mono ${acceptErrors.advance_amount_inr ? 'is-invalid' : ''}`}
                      value={acceptForm.advance_amount_inr}
                      onChange={(e) => {
                        setAcceptForm({ ...acceptForm, advance_amount_inr: e.target.value });
                        if (acceptErrors.advance_amount_inr) setAcceptErrors({});
                      }}
                    />
                    <FieldErrorBubble message={acceptErrors.advance_amount_inr} />
                  </div>
                  <div className="col-md-4">
                    <label className="form-label small fw-semibold">UPI / NEFT UTR Reference</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      placeholder="e.g. UTR202612090045"
                      value={acceptForm.advance_utr_ref}
                      onChange={(e) => setAcceptForm({ ...acceptForm, advance_utr_ref: e.target.value })}
                    />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Billing GSTIN (Auto-detects State)</label>
                    <input
                      data-field="billing_gstin"
                      type="text"
                      maxLength={15}
                      className={`form-control form-control-sm font-mono ${acceptErrors.billing_gstin ? 'is-invalid' : ''}`}
                      placeholder="e.g. 24AAEFK7650C1ZM"
                      value={acceptForm.billing_gstin}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        const pos = resolvePlaceOfSupplyClient(
                          val,
                          acceptForm.place_of_supply_code,
                          acceptForm.place_of_supply_state
                        );
                        setAcceptForm({
                          ...acceptForm,
                          billing_gstin: val,
                          place_of_supply_code: pos.code,
                          place_of_supply_state: pos.name,
                        });
                        if (acceptErrors.billing_gstin) setAcceptErrors({});
                      }}
                    />
                    <FieldErrorBubble message={acceptErrors.billing_gstin} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Place of Supply State *</label>
                    <select
                      className="form-select form-select-sm"
                      value={acceptForm.place_of_supply_code}
                      onChange={(e) => {
                        const st = INDIAN_STATES.find((s) => s.code === e.target.value) || {
                          code: '24',
                          name: 'Gujarat',
                        };
                        setAcceptForm({
                          ...acceptForm,
                          place_of_supply_code: st.code,
                          place_of_supply_state: st.name,
                        });
                      }}
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code} — {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-md-7 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Delivery Factory / Dispatch Address *</label>
                    <input
                      data-field="shipping_address"
                      type="text"
                      className={`form-control form-control-sm ${acceptErrors.shipping_address ? 'is-invalid' : ''}`}
                      placeholder="Full foundry/factory gate address with pincode"
                      value={acceptForm.shipping_address}
                      onChange={(e) => {
                        setAcceptForm({ ...acceptForm, shipping_address: e.target.value });
                        if (acceptErrors.shipping_address) setAcceptErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={acceptErrors.shipping_address} />
                  </div>
                  <div className="col-md-5">
                    <label className="form-label small fw-semibold">Dispatch / Transport Notes</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Optional transport gate instructions"
                      value={acceptForm.delivery_notes}
                      onChange={(e) => setAcceptForm({ ...acceptForm, delivery_notes: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAcceptModalQuote(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-sm btn-success fw-bold px-3">
                  <i className="bi bi-check2-circle me-1"></i>Confirm Order &amp; Queue Fabrication
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Quotation Negotiation Modal */}
      {negModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.7)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h6 className="modal-title fw-bold">
                  Request Modification — <span className="font-mono">{negModal.quote_number}</span>
                </h6>
                <button className="btn-close btn-close-white" onClick={() => setNegModal(null)}></button>
              </div>
              <form
                ref={negFormRef}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  const priceErr = negForm.target_price_inr
                    ? validateNumberRange(negForm.target_price_inr, 'Target Taxable Subtotal', { min: 1 })
                    : null;
                  const firstErr = findFirstFieldError(
                    [
                      { field: 'target_price_inr', error: priceErr },
                      { field: 'feedback', error: validateMinLength(negForm.feedback, 3, 'Engineering / Price Revision Notes') },
                    ],
                    negFormRef
                  );
                  if (firstErr) {
                    setNegErrors({ [firstErr.field]: firstErr.message });
                    return;
                  }
                  setNegErrors({});
                  handleQuoteDecision(
                    negModal.id,
                    'REQUEST_MODIFICATION',
                    negForm.feedback.trim(),
                    negForm.target_price_inr
                  );
                }}
              >
                <div className="modal-body">
                  <div className="mb-2 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Target Taxable Subtotal (INR)</label>
                    <input
                      data-field="target_price_inr"
                      type="number"
                      className={`form-control form-control-sm font-mono ${negErrors.target_price_inr ? 'is-invalid' : ''}`}
                      value={negForm.target_price_inr}
                      onChange={(e) => {
                        setNegForm({ ...negForm, target_price_inr: e.target.value });
                        if (negErrors.target_price_inr) setNegErrors({});
                      }}
                    />
                    <FieldErrorBubble message={negErrors.target_price_inr} />
                  </div>
                  <div className="kpc-field-wrap">
                    <label className="form-label small fw-semibold">Engineering / Price Revision Notes</label>
                    <textarea
                      data-field="feedback"
                      rows="3"
                      className={`form-control form-control-sm ${negErrors.feedback ? 'is-invalid' : ''}`}
                      placeholder="e.g. Request faster 14-day lead time or revised tooling cost..."
                      value={negForm.feedback}
                      onChange={(e) => {
                        setNegForm({ ...negForm, feedback: e.target.value });
                        if (negErrors.feedback) setNegErrors({});
                      }}
                      required
                    ></textarea>
                    <FieldErrorBubble message={negErrors.feedback} />
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setNegModal(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-sm btn-kpc-amber">
                    Send Modification Request
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {cancelOrderModalId && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.7)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleConfirmCancelOrder} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-x-circle me-2 text-kpc-amber"></i>Cancel Pre-Machining Order
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setCancelOrderModalId(null)}></button>
              </div>
              <div className="modal-body">
                <label className="form-label small fw-semibold">Reason for pre-machining order cancellation</label>
                <textarea
                  rows="2"
                  className="form-control form-control-sm"
                  value={cancelOrderReason}
                  onChange={(e) => setCancelOrderReason(e.target.value)}
                  required
                ></textarea>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setCancelOrderModalId(null)}>
                  Keep Order
                </button>
                <button type="submit" className="btn btn-sm btn-danger">
                  Confirm Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
