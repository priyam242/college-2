import React, { useEffect } from 'react';
import { KPC_BRAND, PRODUCTION_STAGES, STAGE_LABEL_MAP } from '../constants';
import KPCLogo from './KPCLogo';

const QC_CHECKLIST_ITEMS = [
  { step: '01', item: 'CAD / CAM Geometry, Parting Line & Core Print Layout Check', criteria: 'Matches customer .STEP/.DWG rev' },
  { step: '02', item: 'Raw Material Grade & Moisture Audit (Timber / Billet Al / CI)', criteria: 'Moisture <10% wood / Cert billet' },
  { step: '03', item: 'Contracted Shrinkage Allowance Rule Verification', criteria: 'Applied as per target casting alloy' },
  { step: '04', item: 'Rough Milling / Seasoned Burma Teak Laminate Joinery', criteria: 'Zero void / tight finger joints' },
  { step: '05', item: '5-Axis VMC / CNC Precision Cavity & Profile Finishing', criteria: 'Surface Ra <= 0.8 um / +/-0.05 mm' },
  { step: '06', item: 'Core Box Fitment, Brass Vent Plugs & Hardened Dowel Alignment', criteria: 'Zero flash mismatch on closing' },
  { step: '07', item: 'Draft Angle & Fillet Radius Verification Across Pockets', criteria: 'Min draft 1.5 deg uniform draw' },
  { step: '08', item: 'Epoxy Pattern Putty, Contour Sanding & Primer Application', criteria: 'Smooth sand-release contours' },
  { step: '09', item: 'IS:1513 Pattern Color Coding & Sealant Lacquer Coating', criteria: 'Machined vs core print colour clear' },
  { step: '10', item: 'Granite Table / CMM First-Article Dimensional Inspection', criteria: 'Signed CMM dimensional sheet' },
  { step: '11', item: 'Protective Export/Foundry Crating & Dispatch Clearance', criteria: 'Tagged with Job # & Pattern Qty' },
];

function parseShrinkagePct(shrinkStr) {
  const match = String(shrinkStr || '1.0').match(/([0-9]+(?:\.[0-9]+)?)/);
  return match ? parseFloat(match[1]) : 1.0;
}

export default function JobCardModal({ job, companyInfo = null, customLogoUrl = null, onClose }) {
  useEffect(() => {
    const onAfterPrint = () => document.body.classList.remove('printing-invoice');
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('printing-invoice');
    };
  }, []);

  if (!job) return null;

  const shrinkPct = parseShrinkagePct(job.shrinkage_allowance);
  const shrinkFactor = 1 + shrinkPct / 100;
  const hasDims = Number(job.length_mm) > 0 && Number(job.width_mm) > 0 && Number(job.height_mm) > 0;
  const adjL = hasDims ? (Number(job.length_mm) * shrinkFactor).toFixed(1) : null;
  const adjW = hasDims ? (Number(job.width_mm) * shrinkFactor).toFixed(1) : null;
  const adjH = hasDims ? (Number(job.height_mm) * shrinkFactor).toFixed(1) : null;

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
      <div className="modal-dialog modal-xl modal-dialog-scrollable">
        <div className="modal-content border-0 shadow-lg">
          <div className="modal-header bg-kpc-slate text-white no-print">
            <div>
              <h5 className="modal-title mb-0 fw-bold">
                <i className="bi bi-clipboard2-check me-2 text-kpc-amber"></i>
                Shop-Floor Job Card &mdash; {job.job_code}
              </h5>
              <small className="text-white-50">
                Internal Workshop Traveller (Engineering Specs &amp; 11-Stage QC Checklist &bull; No Commercial Pricing)
              </small>
            </div>
            <div className="d-flex gap-2">
              <button type="button" className="btn btn-sm btn-kpc-amber fw-semibold" onClick={handlePrint}>
                <i className="bi bi-printer me-1"></i>Print A4 Job Card
              </button>
              <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
            </div>
          </div>

          <div className="modal-body p-4 bg-white print-area" style={{ color: '#0F172A' }}>
            {/* Top Workshop Header */}
            <div className="d-flex justify-content-between align-items-start border-bottom border-2 border-dark pb-3 mb-3">
              <div className="d-flex align-items-start gap-3">
                <KPCLogo size={44} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
                <div>
                  <h4 className="fw-bold mb-1 text-uppercase" style={{ letterSpacing: '0.03em' }}>
                    {companyInfo?.name || KPC_BRAND.name} &mdash; Workshop Traveller
                  </h4>
                  <div className="small text-muted">
                    {companyInfo?.address || KPC_BRAND.address} &bull; Shop Floor Internal Production Sheet
                  </div>
                </div>
              </div>
              <div className="text-end font-mono">
                <div className="badge bg-dark text-white px-2 py-1 fs-6">{job.job_code}</div>
                <div className="small mt-1">
                  Order: <strong>{job.order_number}</strong>
                  {job.rfq_number ? ` | RFQ: ${job.rfq_number}` : ''}
                </div>
                <div className="small text-muted">
                  Priority: <strong>{job.priority || 'NORMAL'}</strong> | Stage:{' '}
                  <strong>{STAGE_LABEL_MAP[job.current_stage] || job.current_stage}</strong>
                </div>
              </div>
            </div>

            {/* Job Allocation & Customer Pattern Ref */}
            <div className="row g-3 mb-3">
              <div className="col-md-6">
                <div className="border rounded p-2 h-100 bg-light">
                  <div className="small fw-bold text-uppercase text-muted mb-1">Workshop Assignment</div>
                  <div className="small">
                    <div><strong>Pattern Title:</strong> {job.title}</div>
                    <div><strong>Assigned Engineer:</strong> {job.assigned_employee_name || 'Unassigned'}</div>
                    <div><strong>Machine Bay / Station:</strong> {job.workstation || 'Odhav CNC / Wood Bay'}</div>
                    <div><strong>Customer Ref:</strong> {job.customer_company || 'Foundry Client'}</div>
                  </div>
                </div>
              </div>
              <div className="col-md-6">
                <div className="border rounded p-2 h-100 bg-light">
                  <div className="small fw-bold text-uppercase text-muted mb-1">Schedule &amp; Quantity</div>
                  <div className="small font-mono">
                    <div><strong>Quantity Ordered:</strong> {job.quantity || 1} Pattern Set(s)</div>
                    <div><strong>Target Dispatch Date:</strong> {job.target_end_date || 'As Scheduled'}</div>
                    <div><strong>Tolerance Standard:</strong> {job.tolerance_spec || 'ISO 2768-f (+/-0.05 mm)'}</div>
                    <div>
                      <strong>Current Progress:</strong> {job.progress_percent}% (
                      {PRODUCTION_STAGES.find((s) => s.key === job.current_stage)?.label || job.current_stage})
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Foundry Engineering & Shrinkage Specs */}
            <div className="border rounded p-3 mb-3">
              <div className="small fw-bold text-uppercase text-muted mb-2">
                Foundry Fabrication Geometry &amp; Shrinkage Allowance
              </div>
              <div className="row g-2 small">
                <div className="col-md-3 col-6">
                  <div className="text-muted">Pattern Type</div>
                  <div className="fw-bold">{job.pattern_type || 'Custom Foundry Pattern'}</div>
                </div>
                <div className="col-md-3 col-6">
                  <div className="text-muted">Pattern Material</div>
                  <div className="fw-bold">{job.material_preference || 'As Per Spec'}</div>
                </div>
                <div className="col-md-3 col-6">
                  <div className="text-muted">Casting Alloy Target</div>
                  <div className="fw-bold">{job.casting_alloy || 'Grey Cast Iron'}</div>
                </div>
                <div className="col-md-3 col-6">
                  <div className="text-muted">Draft / Core Boxes</div>
                  <div className="fw-bold">
                    Draft {job.draft_angle || '1.5 deg'} |{' '}
                    {job.core_box_required ? `Yes (${job.core_boxes_count || 1} Core Box)` : 'No Core Box'}
                  </div>
                </div>
              </div>

              <div className="row g-2 mt-2 pt-2 border-top small font-mono">
                <div className="col-md-6">
                  <div className="text-muted">Customer Raw Casting Envelope (mm):</div>
                  <div className="fw-bold fs-6">
                    {hasDims ? `${job.length_mm} x ${job.width_mm} x ${job.height_mm} mm` : 'As per attached 2D/3D CAD'}
                  </div>
                </div>
                <div className="col-md-6">
                  <div className="text-muted">
                    Shrinkage-Adjusted Pattern Fabrication Envelope (+{shrinkPct}%):
                  </div>
                  <div className="fw-bold fs-6 text-primary">
                    {hasDims ? `${adjL} x ${adjW} x ${adjH} mm` : `Apply +${shrinkPct}% scale to CAD model`}
                  </div>
                </div>
              </div>

              {(job.instructions || job.rfq_notes) && (
                <div className="mt-2 pt-2 border-top small">
                  <strong>Shop Fabrication Notes:</strong> {job.instructions || job.rfq_notes}
                </div>
              )}

              {job.rfq_documents && job.rfq_documents.length > 0 && (
                <div className="mt-2 pt-2 border-top small font-mono">
                  <strong>Referenced CAD Drawings:</strong>{' '}
                  {job.rfq_documents.map((d) => d.file_name).join(', ')}
                </div>
              )}
              {job.external_cad_url && (
                <div className="mt-2 pt-2 border-top small">
                  <strong>Cloud CAD Link:</strong>{' '}
                  <a href={job.external_cad_url} target="_blank" rel="noreferrer" className="font-mono">
                    {job.external_cad_url}
                  </a>
                </div>
              )}
            </div>

            {/* 11-Stage Physical QC Sign-Off Table */}
            <div className="mb-3">
              <div className="small fw-bold text-uppercase text-muted mb-2">
                11-Stage Physical Workshop &amp; QC Inspection Sign-Off
              </div>
              <table className="table table-bordered table-sm small mb-0">
                <thead className="table-light">
                  <tr>
                    <th style={{ width: '52px' }}>Stage</th>
                    <th>Inspection &amp; Fabrication Checkpoint</th>
                    <th style={{ width: '28%' }}>Acceptance Criteria</th>
                    <th style={{ width: '16%' }}>Operator / QC Sign</th>
                  </tr>
                </thead>
                <tbody>
                  {QC_CHECKLIST_ITEMS.map((row) => (
                    <tr key={row.step}>
                      <td className="font-mono text-center fw-bold">{row.step}</td>
                      <td>{row.item}</td>
                      <td className="text-muted">{row.criteria}</td>
                      <td style={{ height: '24px' }}></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="d-flex justify-content-between align-items-center pt-2 border-top small text-muted">
              <span>Confidential Workshop Traveller &mdash; {KPC_BRAND.name}</span>
              <span className="font-mono">QC Supervisor Sign: ______________________</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
