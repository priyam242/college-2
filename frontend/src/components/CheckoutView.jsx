import React, { useEffect, useState } from 'react';
import { formatINR } from '../constants';
import { apiFetch } from '../services/api';

export default function CheckoutView({
  user,
  items,
  fromCart,
  onUpdateQty,
  onRemoveItem,
  onBack,
  onOrderSuccess,
  onGoToOrders,
  onOpenAuth,
  notifyToast,
}) {
  const [companyName, setCompanyName] = useState(
    user?.business_profile?.company_name || user?.full_name || ''
  );
  const [contactPhone, setContactPhone] = useState(user?.phone || '+91 ');
  const [gstin, setGstin] = useState(user?.business_profile?.gstin || '');
  const [shippingAddress, setShippingAddress] = useState(
    user?.business_profile?.shipping_address || user?.business_profile?.billing_address || ''
  );
  const [paymentMethod, setPaymentMethod] = useState('UPI / NEFT Bank Transfer');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [placedOrder, setPlacedOrder] = useState(null);

  useEffect(() => {
    if (user) {
      setCompanyName((prev) => prev || user.business_profile?.company_name || user.full_name || '');
      setContactPhone((prev) => (prev && prev !== '+91 ' ? prev : user.phone || ''));
      setGstin((prev) => prev || user.business_profile?.gstin || '');
      setShippingAddress(
        (prev) =>
          prev ||
          user.business_profile?.shipping_address ||
          user.business_profile?.billing_address ||
          ''
      );
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [user]);

  if (placedOrder) {
    return (
      <div className="container py-5" style={{ maxWidth: '780px' }}>
        <div className="kpc-card p-4 p-md-5 text-center bg-white shadow-sm">
          <div className="d-inline-flex align-items-center justify-content-center rounded-circle bg-success bg-opacity-10 text-success mb-3" style={{ width: '72px', height: '72px' }}>
            <i className="bi bi-check-circle-fill fs-1"></i>
          </div>
          <span className="badge bg-kpc-cobalt font-mono mb-2">ORDER CONFIRMED &amp; QUEUED FOR PRODUCTION</span>
          <h2 className="fw-bold text-kpc-slate mb-2">Thank You! Your Tooling Order is Placed</h2>
          <p className="text-muted small mb-4">
            A manufacturing job card and GST tax invoice have been created automatically for your order.
          </p>

          <div className="row g-3 text-start bg-light rounded-3 p-3 border mb-4 small">
            <div className="col-sm-6">
              <div className="text-muted">Order Number</div>
              <div className="fw-bold font-mono fs-6 text-kpc-slate">{placedOrder.order_number}</div>
            </div>
            <div className="col-sm-6">
              <div className="text-muted">Tax Invoice Number</div>
              <div className="fw-bold font-mono fs-6 text-kpc-cobalt">
                {placedOrder.invoice?.invoice_number || 'Issued in Portal'}
              </div>
            </div>
            <div className="col-sm-6">
              <div className="text-muted">Total Payable (Incl. 18% GST)</div>
              <div className="fw-bold font-mono text-kpc-slate">{formatINR(placedOrder.total_amount_inr)}</div>
            </div>
            <div className="col-sm-6">
              <div className="text-muted">Estimated Dispatch Date</div>
              <div className="fw-bold font-mono text-success">{placedOrder.expected_delivery_date}</div>
            </div>
          </div>

          <div className="d-flex flex-wrap justify-content-center gap-2">
            <button type="button" className="btn btn-kpc-navy fw-semibold px-4" onClick={onGoToOrders}>
              <i className="bi bi-box-seam me-2"></i>Track in My Orders &amp; Download Invoice
            </button>
            <button type="button" className="btn btn-outline-kpc-slate fw-semibold px-4" onClick={onBack}>
              Continue Browsing Catalogue
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!items || items.length === 0) {
    return (
      <div className="container py-5">
        <div className="kpc-card p-5 text-center">
          <i className="bi bi-cart-x fs-1 text-muted"></i>
          <h4 className="fw-bold text-kpc-slate mt-2">No Items in Checkout</h4>
          <p className="small text-muted mb-3">Select a pattern product from the store to proceed with checkout.</p>
          <button type="button" className="btn btn-kpc-cobalt" onClick={onBack}>
            ← Browse All Products
          </button>
        </div>
      </div>
    );
  }

  const subtotal = items.reduce((sum, it) => sum + Number(it.base_price_inr || 0) * Number(it.quantity || 1), 0);
  const cgst = Math.round(subtotal * 0.09);
  const sgst = Math.round(subtotal * 0.09);
  const totalAmount = subtotal + cgst + sgst;

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setError('');
    if (!user) {
      onOpenAuth?.('CUSTOMER', 'Please sign in or register your Customer account to place this order.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        items: items.map((it) => ({
          product_id: it.product_id,
          quantity: Number(it.quantity || 1),
          material_option: it.material,
          remarks: it.remarks || '',
        })),
        shipping_address: shippingAddress.trim(),
        contact_phone: contactPhone.trim(),
        company_name: companyName.trim(),
        gstin: gstin.trim() || null,
        payment_method: paymentMethod,
        notes: notes.trim() || null,
      };
      const result = await apiFetch('/api/orders/direct-checkout', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setPlacedOrder(result);
      onOrderSuccess?.(result, fromCart);
      notifyToast?.('Order Placed Successfully', 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container py-4">
      <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom">
        <div>
          <span className="badge bg-kpc-amber font-mono">INSTANT E-COMMERCE CHECKOUT</span>
          <h3 className="fw-bold text-kpc-slate mb-0 mt-1">Complete Your Pattern Tooling Order</h3>
        </div>
        <button type="button" className="btn btn-sm btn-outline-kpc-slate fw-semibold" onClick={onBack}>
          ← Back
        </button>
      </div>

      {!user && (
        <div className="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
          <div className="small">
            <strong>Sign in required:</strong> Sign in or create a Customer account to link your GST invoice &amp; order tracking.
          </div>
          <button
            type="button"
            className="btn btn-sm btn-kpc-navy fw-semibold"
            onClick={() => onOpenAuth?.('CUSTOMER', 'Sign in or create a Customer account to place your order.')}
          >
            Login / Register Now
          </button>
        </div>
      )}

      {error && <div className="alert alert-danger py-2 small">{error}</div>}

      <form onSubmit={handlePlaceOrder}>
        <div className="row g-4">
          <div className="col-lg-8 d-grid gap-4">
            {/* Step 1: Delivery & GST Details */}
            <div className="kpc-card p-4 bg-white">
              <h5 className="fw-bold text-kpc-slate mb-3">
                <span className="badge bg-kpc-slate me-2 font-mono">1</span>
                Factory Delivery &amp; Billing Details
              </h5>
              <div className="row g-3">
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Company / Recipient Name *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g., Mehta Foundry Works Pvt. Ltd."
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Contact Phone *</label>
                  <input
                    type="text"
                    className="form-control"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 98..."
                    required
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">
                    Buyer GSTIN <span className="text-muted fw-normal">(Optional for B2B ITC)</span>
                  </label>
                  <input
                    type="text"
                    className="form-control font-mono"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    placeholder="24AABCM1234F1Z5"
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small fw-semibold">Special Dispatch Notes (Optional)</label>
                  <input
                    type="text"
                    className="form-control"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Include wooden crating & CMM sheet"
                  />
                </div>
                <div className="col-12">
                  <label className="form-label small fw-semibold">Shipping / Factory Delivery Address *</label>
                  <textarea
                    rows={2}
                    className="form-control"
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Plot No, G.I.D.C. Phase, City, State, PIN"
                    minLength={5}
                    required
                  ></textarea>
                </div>
              </div>
            </div>

            {/* Step 2: Payment Method */}
            <div className="kpc-card p-4 bg-white">
              <h5 className="fw-bold text-kpc-slate mb-3">
                <span className="badge bg-kpc-slate me-2 font-mono">2</span>
                Payment Method
              </h5>
              <div className="row g-3">
                {[
                  [
                    'UPI / NEFT Bank Transfer',
                    'Pay via RTGS / NEFT / Corporate UPI (SBI Odhav Estate Branch details on GST invoice).',
                    'bi-bank',
                  ],
                  [
                    '50% Advance / Pay on Dispatch',
                    '50% booking advance with balance payable against CMM inspection before dispatch.',
                    'bi-cash-coin',
                  ],
                ].map(([methodTitle, desc, icon]) => (
                  <div key={methodTitle} className="col-md-6">
                    <label
                      className={`d-block p-3 rounded-3 border h-100 ${
                        paymentMethod === methodTitle
                          ? 'border-2 border-primary bg-primary bg-opacity-10'
                          : 'bg-light'
                      }`}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="form-check">
                        <input
                          className="form-check-input"
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod === methodTitle}
                          onChange={() => setPaymentMethod(methodTitle)}
                        />
                        <span className="fw-bold text-kpc-slate small">
                          <i className={`bi ${icon} me-1 text-kpc-cobalt`}></i>
                          {methodTitle}
                        </span>
                      </div>
                      <div className="small text-muted mt-1 ps-4">{desc}</div>
                    </label>
                  </div>
                ))}
              </div>
            </div>

            {/* Step 3: Order Items Review */}
            <div className="kpc-card p-4 bg-white">
              <h5 className="fw-bold text-kpc-slate mb-3">
                <span className="badge bg-kpc-slate me-2 font-mono">3</span>
                Review Tooling Items ({items.length})
              </h5>
              <div className="d-grid gap-3">
                {items.map((it, idx) => (
                  <div
                    key={`${it.product_id}-${idx}`}
                    className="d-flex flex-wrap align-items-center justify-content-between gap-3 p-3 rounded border bg-light"
                  >
                    <div className="d-flex align-items-center gap-3">
                      <img
                        src={it.image_url}
                        alt={it.name}
                        className="rounded border bg-white"
                        style={{ width: '68px', height: '54px', objectFit: 'cover' }}
                      />
                      <div>
                        <div className="fw-bold text-kpc-slate small">{it.name}</div>
                        <div className="text-muted" style={{ fontSize: '0.76rem' }}>
                          Finish: <span className="fw-semibold">{it.material}</span>
                          {it.remarks && <span> • Note: {it.remarks}</span>}
                        </div>
                        <div className="font-mono small text-kpc-cobalt fw-semibold">
                          {formatINR(it.base_price_inr)} / unit
                        </div>
                      </div>
                    </div>

                    <div className="d-flex align-items-center gap-3">
                      <div className="input-group input-group-sm" style={{ width: '110px' }}>
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={() => onUpdateQty?.(idx, -1)}
                        >
                          −
                        </button>
                        <span className="form-control text-center font-mono fw-bold">{it.quantity}</span>
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={() => onUpdateQty?.(idx, 1)}
                        >
                          +
                        </button>
                      </div>
                      <div className="fw-bold font-mono text-kpc-slate text-end" style={{ minWidth: '95px' }}>
                        {formatINR(Number(it.base_price_inr) * Number(it.quantity))}
                      </div>
                      {fromCart && items.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => onRemoveItem?.(idx)}
                          aria-label="Remove item"
                        >
                          <i className="bi bi-trash"></i>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Order Summary */}
          <div className="col-lg-4">
            <div className="kpc-card p-4 bg-white position-sticky" style={{ top: '86px' }}>
              <h5 className="fw-bold text-kpc-slate border-bottom pb-2 mb-3">Order Summary</h5>
              <div className="d-grid gap-2 small mb-3">
                <div className="d-flex justify-content-between">
                  <span className="text-muted">Items Ex-Works Subtotal:</span>
                  <span className="font-mono fw-semibold">{formatINR(subtotal)}</span>
                </div>
                <div className="d-flex justify-content-between">
                  <span className="text-muted">CGST (9%):</span>
                  <span className="font-mono">{formatINR(cgst)}</span>
                </div>
                <div className="d-flex justify-content-between">
                  <span className="text-muted">SGST (9%):</span>
                  <span className="font-mono">{formatINR(sgst)}</span>
                </div>
                <div className="d-flex justify-content-between border-top pt-2 mt-1 fs-6 fw-bold text-kpc-slate">
                  <span>Order Total (INR):</span>
                  <span className="font-mono">{formatINR(totalAmount)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="btn btn-kpc-amber btn-lg w-100 fw-bold"
              >
                {submitting ? 'Placing Order...' : 'Confirm & Place Order'}
              </button>

              <div className="text-muted text-center mt-3" style={{ fontSize: '0.75rem' }}>
                <i className="bi bi-shield-lock me-1 text-kpc-cobalt"></i>
                Instant GST Invoice (HSN 8480) &amp; 11-Stage Workshop Tracking activated immediately.
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
