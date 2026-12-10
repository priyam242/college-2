import React, { useEffect } from 'react';
import { KPC_BRAND } from '../constants';
import KPCLogo from './KPCLogo';

export default function ChallanModal({ order, delivery = null, companyInfo = null, customLogoUrl = null, onClose }) {
  useEffect(() => {
    const onAfterPrint = () => document.body.classList.remove('printing-invoice');
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('printing-invoice');
    };
  }, []);

  if (!order) return null;
  const activeDelivery = delivery || (order.deliveries && order.deliveries[order.deliveries.length - 1]) || null;
  if (!activeDelivery) return null;

  const challanNo = activeDelivery.challan_number || `DC-KPC-${String(activeDelivery.id || order.id).padStart(4, '0')}`;
  const items = order.items || [];

  const handlePrint = () => {
    document.body.classList.add('printing-invoice');
    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(() => document.body.classList.remove('printing-invoice'), 400);
      }
    }, 60);
  };

  return (
    <div
      className="modal d-block print-modal-root"
      style={{ backgroundColor: 'rgba(11, 19, 43, 0.78)', zIndex: 1085 }}
    >
      <div className="modal-dialog modal-lg modal-dialog-scrollable">
        <div className="modal-content print-area border-0 shadow-lg">
          <div className="modal-header bg-kpc-slate text-white no-print gap-2">
            <h5 className="modal-title font-mono fs-6 mb-0 me-2">
              <i className="bi bi-truck me-2 text-kpc-amber"></i>
              Delivery Challan / Gate Pass &mdash; {challanNo}
            </h5>
            <div className="d-flex align-items-center gap-2 flex-shrink-0 ms-auto">
              <button type="button" className="btn btn-sm btn-kpc-amber fw-semibold text-nowrap" onClick={handlePrint}>
                <i className="bi bi-printer me-1"></i>Print A4 Gate Pass
              </button>
              <button type="button" className="btn-close btn-close-white m-0" onClick={onClose}></button>
            </div>
          </div>

          <div className="modal-body p-4 bg-white" style={{ color: '#0F172A' }}>
            {/* Plant Consignor Header */}
            <div className="d-flex flex-wrap justify-content-between align-items-start border-bottom border-2 border-dark pb-3 mb-3 gap-2">
              <div className="d-flex align-items-start gap-3">
                <KPCLogo size={46} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
                <div>
                  <h4 className="fw-bold text-kpc-navy mb-0">{companyInfo?.name || KPC_BRAND.name}</h4>
                  <div className="small text-muted">{companyInfo?.tagline || 'Precision Wooden & Metallic Foundry Pattern Tooling'}</div>
                  <div className="small">{companyInfo?.address || KPC_BRAND.address}</div>
                  <div className="small">
                    Phone: {companyInfo?.phone_landline || KPC_BRAND.phoneLandline} |{' '}
                    {companyInfo?.phone_mobile || KPC_BRAND.phoneMobile}
                  </div>
                  <div className="small fw-bold font-mono text-kpc-navy mt-1">
                    GSTIN: {companyInfo?.gstin || KPC_BRAND.gstin} | State Code: {companyInfo?.state_code || KPC_BRAND.stateCode}
                  </div>
                </div>
              </div>
              <div className="text-end font-mono">
                <span className="badge bg-dark text-white fs-6 mb-1">DELIVERY CHALLAN / GATE PASS</span>
                <div className="small">
                  <strong>Challan No:</strong> {challanNo}
                </div>
                <div className="small">
                  <strong>Order Ref:</strong> {order.order_number}
                </div>
                <div className="small">
                  <strong>Dispatch Date:</strong> {activeDelivery.dispatch_date || new Date().toLocaleDateString('en-IN')}
                </div>
                <div className="small">
                  <strong>HSN Code:</strong> {companyInfo?.hsn_code || '8480'} (Foundry Moulding Patterns)
                </div>
              </div>
            </div>

            {/* Consignee + Transport LR Bilty */}
            <div className="row g-3 mb-3">
              <div className="col-md-6">
                <div className="p-3 bg-light rounded border h-100">
                  <div className="small fw-bold text-uppercase text-kpc-navy mb-1">Consignee / Foundry Delivery To</div>
                  <div className="fw-bold">{order.customer_company || order.customer_name}</div>
                  {(order.shipping_address || order.buyer_address) && (
                    <div className="small text-muted mt-1">{order.shipping_address || order.buyer_address}</div>
                  )}
                  <div className="small mt-1">
                    <strong>Buyer GSTIN:</strong>{' '}
                    <span className="font-mono">{order.buyer_gstin || 'Unregistered / B2B'}</span>
                  </div>
                  <div className="small">
                    <strong>Receiver / Contact:</strong> {activeDelivery.receiver_name || order.customer_name}
                    {order.customer_phone ? ` (${order.customer_phone})` : ''}
                  </div>
                </div>
              </div>
              <div className="col-md-6">
                <div className="p-3 bg-light rounded border h-100">
                  <div className="small fw-bold text-uppercase text-kpc-navy mb-1">Transport &amp; LR / Bilty Particulars</div>
                  <div className="small font-mono">
                    <div><strong>Transporter / Tempo:</strong> {activeDelivery.transporter_name}</div>
                    <div><strong>LR / Bilty No:</strong> {activeDelivery.lr_number || 'Direct Hand/Tempo'}</div>
                    <div><strong>Vehicle No:</strong> {activeDelivery.vehicle_number || 'Local Commercial Tempo'}</div>
                    <div><strong>Driver Mobile:</strong> {activeDelivery.driver_phone || 'N/A'}</div>
                    <div>
                      <strong>Dispatch Status:</strong>{' '}
                      <span className="badge bg-kpc-cobalt">{activeDelivery.status}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Physical Consignment Table */}
            <div className="table-responsive mb-3">
              <table className="table table-bordered table-sm align-middle mb-0">
                <thead className="table-light">
                  <tr>
                    <th style={{ width: '44px' }}>#</th>
                    <th>Pattern / Core Box / Match Plate Description</th>
                    <th>Material Spec</th>
                    <th className="text-center">HSN</th>
                    <th className="text-center">Qty (Sets)</th>
                    <th className="text-center">Packing Condition</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length > 0 ? (
                    items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="font-mono">{idx + 1}</td>
                        <td className="fw-semibold">{it.item_name}</td>
                        <td className="small text-muted">{it.material || 'Precision Foundry Tooling'}</td>
                        <td className="text-center font-mono">8480</td>
                        <td className="text-center font-mono fw-bold">{it.quantity || 1}</td>
                        <td className="text-center small text-success fw-semibold">QC Passed &amp; Crated</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="font-mono">1</td>
                      <td className="fw-semibold">Custom Pattern Tooling ({order.order_number})</td>
                      <td className="small text-muted">Foundry Pattern Set</td>
                      <td className="text-center font-mono">8480</td>
                      <td className="text-center font-mono fw-bold">1</td>
                      <td className="text-center small text-success fw-semibold">QC Passed &amp; Crated</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {activeDelivery.dispatch_notes && (
              <div className="border rounded p-2 bg-light small mb-3">
                <strong>Gate Dispatch Remarks:</strong> {activeDelivery.dispatch_notes}
              </div>
            )}

            <div className="row g-3 mt-4 pt-3 border-top small text-center">
              <div className="col-4">
                <div className="mt-4 pt-2 border-top fw-semibold">Prepared By (Odhav Dispatch)</div>
              </div>
              <div className="col-4">
                <div className="mt-4 pt-2 border-top fw-semibold">Transporter / Driver Signature</div>
              </div>
              <div className="col-4">
                <div className="mt-4 pt-2 border-top fw-semibold">Receiver&apos;s Signature &amp; Stamp</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
