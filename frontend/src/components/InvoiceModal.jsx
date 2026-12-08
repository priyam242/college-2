import React, { useState } from 'react';
import { formatINR } from '../constants';
import { apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';

export default function InvoiceModal({ invoice, onClose, onPaid, canPay }) {
  const [amount, setAmount] = useState(invoice ? invoice.balance_due_inr : 0);
  const [method, setMethod] = useState('NEFT_RTGS');
  const [notes, setNotes] = useState('B2B Invoice Settlement');
  const [paying, setPaying] = useState(false);
  const [msg, setMsg] = useState('');

  if (!invoice) return null;

  const handlePay = async (e) => {
    e.preventDefault();
    setPaying(true);
    setMsg('');
    try {
      const res = await apiFetch('/api/billing/payments', {
        method: 'POST',
        body: JSON.stringify({
          order_id: invoice.order_id,
          amount_inr: Number(amount),
          method,
          notes,
        }),
      });
      realtimeBus.publishLocal('PAYMENT_RECORDED', res);
      setMsg(`Payment recorded (${res.payment_ref})`);
      if (onPaid) onPaid();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setPaying(false);
    }
  };

  const handlePrint = () => {
    document.body.classList.add('printing-invoice');
    setTimeout(() => {
      window.print();
      document.body.classList.remove('printing-invoice');
    }, 50);
  };

  return (
    <div className="modal d-block print-modal-root" style={{ backgroundColor: 'rgba(11, 19, 43, 0.65)' }}>
      <div className="modal-dialog modal-lg modal-dialog-scrollable">
        <div className="modal-content print-area">
          <div className="modal-header bg-kpc-slate text-white no-print">
            <h5 className="modal-title font-mono">
              <i className="bi bi-receipt me-2"></i>Tax Invoice — {invoice.invoice_number}
            </h5>
            <div className="d-flex gap-2">
              <button className="btn btn-sm btn-kpc-amber" onClick={handlePrint}>
                <i className="bi bi-printer me-1"></i>Print / Save A4 PDF
              </button>
              <button className="btn-close btn-close-white" onClick={onClose}></button>
            </div>
          </div>

          <div className="modal-body p-4">
            <div className="d-flex justify-content-between align-items-start border-bottom pb-3 mb-3">
              <div>
                <h4 className="fw-bold text-kpc-navy mb-0">{invoice.seller.name}</h4>
                <div className="small text-muted">Manufacturer of Wooden &amp; Metallic Patterns</div>
                <div className="small">{invoice.seller.address}</div>
                <div className="small">Phone: {invoice.seller.phone}</div>
                <div className="small fw-bold text-kpc-navy">GSTIN: {invoice.seller.gstin}</div>
              </div>
              <div className="text-end">
                <span className="badge bg-kpc-navy fs-6 mb-1">TAX INVOICE (GST)</span>
                <div className="small"><strong>Invoice No:</strong> {invoice.invoice_number}</div>
                <div className="small"><strong>Order No:</strong> {invoice.order_number}</div>
                <div className="small"><strong>HSN Code:</strong> {invoice.hsn_sac_code}</div>
                <div className="small">
                  <strong>Status:</strong>{' '}
                  <span className={`badge ${invoice.status === 'PAID' ? 'bg-success' : 'bg-warning text-dark'}`}>
                    {invoice.status}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-light rounded border mb-3">
              <div className="small fw-bold text-kpc-navy">Billed To (Buyer):</div>
              <div className="fw-bold">{invoice.buyer.company_name}</div>
              <div className="small">{invoice.buyer.address}</div>
              <div className="small">
                <strong>Buyer GSTIN:</strong> {invoice.buyer.gstin} | <strong>Contact:</strong> {invoice.buyer.contact}
              </div>
            </div>

            <table className="table table-bordered table-sm align-middle">
              <thead className="table-light">
                <tr>
                  <th>#</th>
                  <th>Pattern / Tooling Description (HSN {invoice.hsn_sac_code})</th>
                  <th className="text-center">Qty</th>
                  <th className="text-end">Rate</th>
                  <th className="text-end">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((it, idx) => (
                  <tr key={idx}>
                    <td>{idx + 1}</td>
                    <td>
                      <div className="fw-semibold">{it.item_name}</div>
                      <small className="text-muted">Material: {it.material}</small>
                    </td>
                    <td className="text-center">{it.quantity}</td>
                    <td className="text-end">{formatINR(it.unit_price_inr)}</td>
                    <td className="text-end">{formatINR(it.line_total_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="row justify-content-end">
              <div className="col-md-6">
                <div className="small text-muted">
                  <strong>Bank Details:</strong> {invoice.seller.bank_name}
                  <br />
                  A/C: {invoice.seller.account_number} | IFSC: {invoice.seller.ifsc_code}
                </div>
              </div>
              <div className="col-md-6">
                <table className="table table-sm mb-0">
                  <tbody>
                    <tr>
                      <td>Taxable Subtotal</td>
                      <td className="text-end">{formatINR(invoice.subtotal_inr)}</td>
                    </tr>
                    <tr>
                      <td>CGST (9%)</td>
                      <td className="text-end">{formatINR(invoice.cgst_inr)}</td>
                    </tr>
                    <tr>
                      <td>SGST (9%)</td>
                      <td className="text-end">{formatINR(invoice.sgst_inr)}</td>
                    </tr>
                    <tr className="fw-bold table-light">
                      <td>Grand Total (INR)</td>
                      <td className="text-end text-kpc-navy">{formatINR(invoice.total_amount_inr)}</td>
                    </tr>
                    <tr>
                      <td>Paid Amount</td>
                      <td className="text-end text-success">{formatINR(invoice.paid_amount_inr)}</td>
                    </tr>
                    <tr className="fw-bold">
                      <td>Balance Due</td>
                      <td className="text-end text-kpc-amber font-mono">{formatINR(invoice.balance_due_inr)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {canPay && invoice.balance_due_inr > 0 && (
              <form onSubmit={handlePay} className="mt-4 p-3 border rounded bg-light no-print">
                <h6 className="fw-bold text-kpc-navy mb-2">
                  <i className="bi bi-credit-card me-1"></i>Record Online / NEFT Payment
                </h6>
                {msg && <div className="alert alert-info py-1 small">{msg}</div>}
                <div className="row g-2 align-items-end">
                  <div className="col-md-4">
                    <label className="form-label small">Amount (INR)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="form-control form-control-sm"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-md-3">
                    <label className="form-label small">Method</label>
                    <select
                      className="form-select form-select-sm"
                      value={method}
                      onChange={(e) => setMethod(e.target.value)}
                    >
                      <option value="NEFT_RTGS">NEFT / RTGS</option>
                      <option value="UPI_B2B">Corporate UPI</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </div>
                  <div className="col-md-3">
                    <label className="form-label small">Ref / Notes</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>
                  <div className="col-md-2">
                    <button type="submit" disabled={paying} className="btn btn-sm btn-kpc-cobalt w-100">
                      {paying ? '...' : 'Pay Now'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
