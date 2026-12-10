import React, { useEffect, useState } from 'react';
import { KPC_BRAND, amountToIndianWords, formatINR } from '../constants';
import { apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';
import KPCLogo from './KPCLogo';

export default function InvoiceModal({
  invoice,
  quotation = null,
  companyInfo = null,
  customLogoUrl = null,
  onClose,
  onPaid,
  canPay = false,
}) {
  const isQuoteMode = Boolean(quotation && !invoice);
  const doc = invoice || quotation;

  const [amount, setAmount] = useState(invoice ? invoice.balance_due_inr : 0);
  const [method, setMethod] = useState('NEFT_RTGS');
  const [utrRef, setUtrRef] = useState('');
  const [notes, setNotes] = useState('Balance Settlement');
  const [paying, setPaying] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setAmount(invoice ? invoice.balance_due_inr : 0);
    setUtrRef('');
    setMsg('');
  }, [invoice?.id, invoice?.balance_due_inr]);

  if (!doc) return null;

  const quoteValidUntil = isQuoteMode && quotation?.created_at
    ? new Date(
        new Date(quotation.created_at).getTime() + Number(quotation.validity_days || 15) * 86400000
      ).toLocaleDateString('en-IN')
    : null;

  const seller = invoice?.seller || quotation?.seller || {
    name: companyInfo?.name || KPC_BRAND.name,
    address: companyInfo?.address || KPC_BRAND.address,
    gstin: companyInfo?.gstin || KPC_BRAND.gstin,
    state_code: companyInfo?.state_code || KPC_BRAND.stateCode,
    state_name: companyInfo?.state_code && companyInfo.state_code !== '24' ? `Code ${companyInfo.state_code}` : KPC_BRAND.stateName,
    phone: companyInfo
      ? `${companyInfo.phone_landline || KPC_BRAND.phoneLandline} | ${companyInfo.phone_mobile || KPC_BRAND.phoneMobile}`
      : `${KPC_BRAND.phoneLandline} | ${KPC_BRAND.phoneMobile}`,
    email: companyInfo?.email || KPC_BRAND.email,
    bank_name: companyInfo?.bank_name || '',
    bank_branch: companyInfo?.bank_branch || '',
    bank_account_holder: companyInfo?.bank_account_holder || companyInfo?.name || KPC_BRAND.name,
    account_number: companyInfo?.account_number || '',
    ifsc_code: companyInfo?.ifsc_code || '',
    bank_upi_id: companyInfo?.bank_upi_id || '',
  };

  const posCode = String(doc.place_of_supply_code || '24').padStart(2, '0');
  const posState = doc.place_of_supply_state || (posCode === '24' ? 'Gujarat' : 'India');
  const isInterState =
    doc.tax_type === 'INTER_STATE_IGST' || Number(doc.igst_inr || 0) > 0 || posCode !== '24';

  const buyer = invoice?.buyer || {
    company_name: quotation.customer_company || quotation.customer_name || 'B2B Buyer',
    gstin: quotation.buyer_gstin || quotation.customer_gstin || 'Unregistered / B2B',
    place_of_supply: `${posState} (${posCode})`,
    address: quotation.customer_address || '',
    contact: quotation.customer_name || '',
    email: '',
  };

  const lineItems = invoice
    ? invoice.items || []
    : (quotation.items || []).map((it) => ({
        item_name: it.description,
        material: `HSN ${it.hsn_code || '8480'}`,
        quantity: it.quantity,
        unit: it.unit || 'Set',
        unit_price_inr: it.unit_price_inr,
        line_total_inr: it.line_total_inr,
      }));

  const grandTotal = Number(invoice ? invoice.total_amount_inr : quotation.total_inr || 0);
  const hsnCode = invoice?.hsn_sac_code || quotation?.items?.[0]?.hsn_code || companyInfo?.hsn_code || '8480';
  const payments = invoice?.payments || [];

  const handlePay = async (e) => {
    e.preventDefault();
    setMsg('');
    const maxBal = Number(invoice?.balance_due_inr || 0);
    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      setMsg('Payment Error: Enter a valid payment amount greater than ₹0.');
      return;
    }
    if (maxBal > 0 && payAmt > maxBal + 0.01) {
      setMsg(`Payment Error: Amount cannot exceed balance due (${formatINR(maxBal)}).`);
      return;
    }
    setPaying(true);
    try {
      const res = await apiFetch('/api/billing/payments', {
        method: 'POST',
        body: JSON.stringify({
          order_id: invoice.order_id,
          amount_inr: payAmt,
          method,
          utr_ref: utrRef.trim() || null,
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
    }, 60);
  };

  return (
    <div className="modal d-block print-modal-root" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)' }}>
      <div className="modal-dialog modal-lg modal-dialog-scrollable">
        <div className="modal-content print-area">
          <div className="modal-header bg-kpc-slate text-white no-print gap-2">
            <h5 className="modal-title font-mono fs-6 mb-0 me-2">
              <i className={`bi ${isQuoteMode ? 'bi-file-earmark-text' : 'bi-receipt'} me-2`}></i>
              {isQuoteMode
                ? `Official GST Quotation — ${quotation.quote_number}`
                : `Tax Invoice — ${invoice.invoice_number}`}
            </h5>
            <div className="d-flex align-items-center gap-2 flex-shrink-0 ms-auto">
              <button className="btn btn-sm btn-kpc-amber fw-semibold text-nowrap" onClick={handlePrint}>
                <i className="bi bi-printer me-1"></i>Print / Save A4 PDF
              </button>
              <button className="btn-close btn-close-white m-0" onClick={onClose}></button>
            </div>
          </div>

          <div className="modal-body p-4">
            {/* Supplier Header */}
            <div className="d-flex justify-content-between align-items-start border-bottom pb-3 mb-3">
              <div className="d-flex align-items-start gap-3">
                <KPCLogo size={46} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
                <div>
                  <h4 className="fw-bold text-kpc-navy mb-0">{seller.name}</h4>
                  <div className="small text-muted">Manufacturer of Precision Wooden &amp; Metallic Foundry Patterns</div>
                  <div className="small">{seller.address}</div>
                  <div className="small">Phone: {seller.phone} | Email: {seller.email || KPC_BRAND.email}</div>
                  <div className="small fw-bold text-kpc-navy font-mono mt-1">
                    Supplier GSTIN: {seller.gstin} | State Code: {seller.state_name || 'Gujarat'} ({seller.state_code || '24'})
                  </div>
                </div>
              </div>
              <div className="text-end">
                <span className="badge bg-kpc-navy fs-6 mb-1">
                  {isQuoteMode ? 'OFFICIAL QUOTATION (GST)' : 'TAX INVOICE (GST)'}
                </span>
                <div className="small">
                  <strong>{isQuoteMode ? 'Quote No:' : 'Invoice No:'}</strong>{' '}
                  <span className="font-mono">{isQuoteMode ? quotation.quote_number : invoice.invoice_number}</span>
                </div>
                <div className="small">
                  <strong>{isQuoteMode ? 'RFQ Ref:' : 'Order No:'}</strong>{' '}
                  <span className="font-mono">{isQuoteMode ? quotation.rfq_number : invoice.order_number}</span>
                </div>
                <div className="small">
                  <strong>HSN/SAC Code:</strong> <span className="font-mono">{hsnCode}</span>
                </div>
                <div className="small">
                  <strong>Date:</strong>{' '}
                  <span className="font-mono">
                    {new Date(isQuoteMode ? quotation.created_at : invoice.issued_at).toLocaleDateString('en-IN')}
                  </span>
                </div>
                <div className="small mt-1">
                  <strong>Status:</strong>{' '}
                  <span
                    className={`badge ${
                      doc.status === 'PAID' || doc.status === 'ACCEPTED' ? 'bg-success' : 'bg-warning text-dark'
                    }`}
                  >
                    {doc.status}
                  </span>
                </div>
              </div>
            </div>

            {/* Buyer & Place of Supply Box */}
            <div className="row g-2 mb-3">
              <div className="col-md-7">
                <div className="p-3 bg-light rounded border h-100">
                  <div className="small fw-bold text-kpc-navy">Billed To (Buyer):</div>
                  <div className="fw-bold">{buyer.company_name}</div>
                  {buyer.address && <div className="small text-muted">{buyer.address}</div>}
                  <div className="small mt-1">
                    <strong>Buyer GSTIN:</strong>{' '}
                    <span className="font-mono">{buyer.gstin || 'Unregistered / B2B'}</span>
                  </div>
                  <div className="small">
                    <strong>Contact:</strong> {buyer.contact}
                  </div>
                </div>
              </div>
              <div className="col-md-5">
                <div className="p-3 bg-light rounded border h-100">
                  <div className="small fw-bold text-kpc-navy">GST Supply Classification:</div>
                  <div className="small mt-1">
                    <strong>Place of Supply:</strong>{' '}
                    <span className="font-mono fw-semibold">{posState} ({posCode})</span>
                  </div>
                  <div className="small">
                    <strong>Supply Regime:</strong>{' '}
                    <span className={`badge ${isInterState ? 'bg-info text-dark' : 'bg-kpc-cobalt'} font-mono`}>
                      {isInterState ? 'Inter-State (IGST 18%)' : 'Intra-State Gujarat (CGST 9% + SGST 9%)'}
                    </span>
                  </div>
                  {isQuoteMode && (
                    <div className="small mt-1">
                      <strong>Lead Time:</strong> {quotation.lead_time_days} Days |{' '}
                      <span className="badge bg-warning text-dark font-mono">
                        Valid for {quotation.validity_days || 15} Days
                        {quoteValidUntil ? ` (Until ${quoteValidUntil})` : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {isQuoteMode && (quotation.rfq_material || quotation.rfq_dimensions || quotation.rfq_shrinkage) && (
              <div className="border rounded p-2 px-3 bg-light small mb-3 font-mono">
                <strong>Technical Pattern Specs:</strong>{' '}
                {quotation.rfq_pattern_type || 'Foundry Pattern'} | Material: {quotation.rfq_material || 'Custom'}
                {quotation.rfq_dimensions ? ` | Size: ${quotation.rfq_dimensions}` : ''}
                {quotation.rfq_alloy ? ` | Alloy: ${quotation.rfq_alloy}` : ''}
                {quotation.rfq_shrinkage ? ` | Shrinkage: ${quotation.rfq_shrinkage}` : ''}
                {quotation.rfq_tolerance ? ` | Tol: ${quotation.rfq_tolerance}` : ''}
              </div>
            )}

            {/* Itemised Table */}
            <table className="table table-bordered table-sm align-middle">
              <thead className="table-light">
                <tr>
                  <th>#</th>
                  <th>Pattern / Tooling Description (HSN {hsnCode})</th>
                  <th className="text-center">Qty</th>
                  <th className="text-end">Rate (INR)</th>
                  <th className="text-end">Taxable Amount</th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((it, idx) => (
                  <tr key={idx}>
                    <td>{idx + 1}</td>
                    <td>
                      <div className="fw-semibold">{it.item_name}</div>
                      {it.material && <small className="text-muted">Spec: {it.material}</small>}
                    </td>
                    <td className="text-center font-mono">
                      {it.quantity} {it.unit || 'Set'}
                    </td>
                    <td className="text-end font-mono">{formatINR(it.unit_price_inr)}</td>
                    <td className="text-end font-mono">{formatINR(it.line_total_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Tax Breakdown & Bank / Terms */}
            <div className="row g-3 align-items-start">
              <div className="col-md-6">
                <div className="p-2 border rounded bg-light small mb-2">
                  <strong>Amount Chargeable (in words):</strong>
                  <div className="fw-semibold text-kpc-navy mt-1">
                    INR {amountToIndianWords(grandTotal)}
                  </div>
                </div>
                {seller.bank_name ? (
                  <div className="small text-muted">
                    <strong>Bank Details:</strong> {seller.bank_name}
                    {seller.bank_branch ? ` (${seller.bank_branch})` : ''}
                    <br />
                    {seller.bank_account_holder ? (
                      <>
                        A/C Name: {seller.bank_account_holder}
                        <br />
                      </>
                    ) : null}
                    A/C: {seller.account_number} | IFSC: {seller.ifsc_code}
                    {seller.bank_upi_id ? ` | UPI: ${seller.bank_upi_id}` : ''}
                  </div>
                ) : (
                  <div className="small text-muted">
                    <strong>Payment Terms:</strong>{' '}
                    {quotation?.payment_terms || '50% Advance, 50% Against Inspection Before Dispatch'}
                  </div>
                )}
                {payments.length > 0 && (
                  <div className="mt-2 small border-top pt-2">
                    <strong>Recorded Payments / Advance UTR:</strong>
                    {payments.map((p) => {
                      const utrMatch = String(p.notes || '').match(/UTR:\s*([^|]+)/i);
                      const utrText = utrMatch ? utrMatch[1].trim() : '';
                      const showUtr = utrText && utrText !== p.payment_ref;
                      return (
                        <div key={p.payment_ref} className="font-mono text-success" style={{ fontSize: '0.78rem' }}>
                          • {p.payment_ref}
                          {showUtr ? ` (UTR: ${utrText})` : ''} — {formatINR(p.amount_inr)} ({p.method})
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="col-md-6">
                <table className="table table-sm table-bordered mb-0">
                  <tbody>
                    <tr>
                      <td>Taxable Value (Subtotal)</td>
                      <td className="text-end font-mono">{formatINR(doc.subtotal_inr)}</td>
                    </tr>
                    {isInterState ? (
                      <tr>
                        <td>IGST @ 18% (Inter-State Supply)</td>
                        <td className="text-end font-mono">{formatINR(doc.igst_inr)}</td>
                      </tr>
                    ) : (
                      <>
                        <tr>
                          <td>CGST @ 9% (Central Tax)</td>
                          <td className="text-end font-mono">{formatINR(doc.cgst_inr)}</td>
                        </tr>
                        <tr>
                          <td>SGST @ 9% (Gujarat State Tax)</td>
                          <td className="text-end font-mono">{formatINR(doc.sgst_inr)}</td>
                        </tr>
                      </>
                    )}
                    <tr className="fw-bold table-light">
                      <td>Grand Total (Incl. GST)</td>
                      <td className="text-end text-kpc-navy font-mono">{formatINR(grandTotal)}</td>
                    </tr>
                    {!isQuoteMode && (
                      <>
                        <tr>
                          <td>Advance / Paid Amount</td>
                          <td className="text-end text-success font-mono">{formatINR(invoice.paid_amount_inr)}</td>
                        </tr>
                        <tr className="fw-bold">
                          <td>Balance Due</td>
                          <td className="text-end text-kpc-amber font-mono">{formatINR(invoice.balance_due_inr)}</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Authorised Signatory */}
            <div className="d-flex justify-content-between align-items-end mt-4 pt-3 border-top small">
              <div className="text-muted">
                Declaration: We declare that this document shows the actual price of foundry tooling described
                under HSN {hsnCode} and that all particulars are true and correct.
              </div>
              <div className="text-end ms-3" style={{ minWidth: '210px' }}>
                <div className="fw-bold text-kpc-navy">For {seller.name}</div>
                <div className="text-muted mt-4 pt-2 border-top">Authorised Signatory</div>
              </div>
            </div>

            {!isQuoteMode && canPay && invoice.balance_due_inr > 0 && (
              <form noValidate onSubmit={handlePay} className="mt-4 p-3 border rounded bg-light no-print">
                <h6 className="fw-bold text-kpc-navy mb-2">
                  <i className="bi bi-credit-card me-1"></i>Record Online / NEFT Payment
                </h6>
                {msg && (
                  <div className={`alert ${msg.startsWith('Payment Error') ? 'alert-danger' : 'alert-info'} py-1 small`}>
                    {msg}
                  </div>
                )}
                <div className="row g-2 align-items-end">
                  <div className="col-md-3 col-6">
                    <label className="form-label small">Amount (INR)</label>
                    <input
                      type="number"
                      min="1"
                      max={invoice.balance_due_inr}
                      step="0.01"
                      className="form-control form-control-sm font-mono"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-md-3 col-6">
                    <label className="form-label small">Method</label>
                    <select
                      className="form-select form-select-sm"
                      value={method}
                      onChange={(e) => setMethod(e.target.value)}
                    >
                      <option value="NEFT_RTGS">NEFT / RTGS</option>
                      <option value="UPI">UPI / Corporate QR</option>
                      <option value="BANK_TRANSFER">IMPS / Bank Transfer</option>
                      <option value="CHEQUE">Cheque / DD</option>
                    </select>
                  </div>
                  <div className="col-md-3 col-6">
                    <label className="form-label small">UTR / Txn Ref No.</label>
                    <input
                      type="text"
                      className="form-control form-control-sm font-mono"
                      placeholder="UTR / IMPS Ref"
                      value={utrRef}
                      onChange={(e) => setUtrRef(e.target.value)}
                    />
                  </div>
                  <div className="col-md-3 col-6">
                    <button type="submit" disabled={paying} className="btn btn-sm btn-success w-100 fw-semibold">
                      {paying ? 'Recording...' : 'Submit Balance UTR'}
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
