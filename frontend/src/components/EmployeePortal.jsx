import React, { useEffect, useRef, useState } from 'react';
import { PRODUCTION_STAGES, STAGE_LABEL_MAP } from '../constants';
import { apiBootstrapOnce, apiFetch, getTabAuth } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile } from '../utils/imageCompressor';
import ProductionTracker from './ProductionTracker';
import CADPreviewModal from './CADPreviewModal';
import ChangePasswordCard from './ChangePasswordCard';
import JobCardModal from './JobCardModal';
import Sidebar from './Sidebar';

export default function EmployeePortal({
  user,
  initialBootstrap = null,
  onConsumeBootstrap,
  refreshTrigger,
  requestedTab,
  onTabChange,
  onNotificationsSync,
  sidebarCollapsed = false,
  mobileSidebarOpen = false,
  onCloseMobileSidebar,
  onGoPublicHome,
  onLogout,
}) {
  const [tab, setTab] = useState(requestedTab?.tab || 'jobs');

  const handleSelectTab = (nextTab) => {
    setTab(nextTab);
    onTabChange?.(nextTab);
  };

  useEffect(() => {
    if (requestedTab?.tab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [jobs, setJobs] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [selectedJob, setSelectedJob] = useState(null);
  const [stage, setStage] = useState('WOOD_CNC_MACHINING');
  const [progress, setProgress] = useState(50);
  const [remarks, setRemarks] = useState('');
  const [consumedMaterialId, setConsumedMaterialId] = useState('');
  const [consumedQty, setConsumedQty] = useState('');
  const [photo, setPhoto] = useState(null);
  const [issueForm, setIssueForm] = useState({ title: '', severity: 'MEDIUM', description: '', delay_days: 0 });
  const [feedback, setFeedback] = useState('');
  const [connError, setConnError] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [jobCardModalJob, setJobCardModalJob] = useState(null);
  const hasLoadedRef = useRef(false);
  const lastBootstrapRef = useRef(null);
  const lastRefreshRef = useRef(refreshTrigger);

  const applyBootstrap = (boot) => {
    hasLoadedRef.current = true;
    setConnError(false);
    const jobsData = Array.isArray(boot?.jobs) ? boot.jobs : [];
    const matData = Array.isArray(boot?.materials) ? boot.materials : [];
    setJobs(jobsData);
    setMaterials(matData);
    if (Array.isArray(boot?.notifications)) {
      onNotificationsSync?.(boot.notifications);
    }
    if (selectedJob) {
      const updated = jobsData.find((j) => j.id === selectedJob.id);
      if (updated) {
        setSelectedJob(updated);
        setStage(updated.current_stage);
        setProgress(updated.progress_percent);
      }
    } else if (jobsData.length > 0) {
      setSelectedJob(jobsData[0]);
      setStage(jobsData[0].current_stage);
      setProgress(jobsData[0].progress_percent);
    }
  };

  const loadData = async (force = false) => {
    const fetchOnce = () => apiBootstrapOnce('/api/bootstrap/employee', force);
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
    if (requestedTab?.tab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);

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
    loadData();
  }, [refreshTrigger]);

  const handleStageUpdate = async (e, overrideComplete = false) => {
    e.preventDefault();
    if (!selectedJob) return;
    setFeedback('');
    const targetStage = overrideComplete ? 'ORDER_COMPLETED' : stage;
    const targetPct = overrideComplete ? 100 : progress;
    const targetRemarks = overrideComplete
      ? remarks || 'Job fabricated, CMM verified, and marked 100% complete.'
      : remarks;

    const fd = new FormData();
    fd.append('stage', targetStage);
    fd.append('progress_percent', String(targetPct));
    fd.append('remarks', targetRemarks || `Moved to ${targetStage}`);
    if (consumedMaterialId && Number(consumedQty) > 0) {
      fd.append('consumed_material_id', String(consumedMaterialId));
      fd.append('consumed_qty', String(consumedQty));
    }
    try {
      if (photo) {
        const compressedPhoto = await compressImageFile(photo);
        fd.append('photo', compressedPhoto);
      }
      const res = await apiFetch(`/api/orders/jobs/${selectedJob.id}/progress`, {
        method: 'POST',
        body: fd,
      });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', res);
      if (res.consumed_material_name) {
        realtimeBus.publishLocal('INVENTORY_UPDATED', res);
      }
      setRemarks('');
      setConsumedMaterialId('');
      setConsumedQty('');
      setPhoto(null);
      const stockNote = res.consumed_material_name
        ? ` | Deducted ${res.consumed_qty} ${res.consumed_unit || ''} ${res.consumed_material_name} (Remaining: ${res.remaining_stock}${res.is_low_stock ? ' LOW STOCK!' : ''})`
        : '';
      setFeedback(`Updated ${res.job_code} to ${res.stage} (${res.progress_percent}%)${stockNote} — synced live!`);
      await loadData();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleReportIssue = async (e) => {
    e.preventDefault();
    if (!selectedJob) return;
    try {
      const res = await apiFetch(`/api/orders/jobs/${selectedJob.id}/issues`, {
        method: 'POST',
        body: JSON.stringify({ ...issueForm, delay_days: Number(issueForm.delay_days) }),
      });
      realtimeBus.publishLocal('PRODUCTION_ISSUE', res);
      setIssueForm({ title: '', severity: 'MEDIUM', description: '', delay_days: 0 });
      setFeedback('Production issue logged and Admin notified in real time.');
      await loadData();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const handleDownloadCad = async (doc) => {
    try {
      const { token } = getTabAuth();
      const res = await fetch(`/api/rfqs/documents/${doc.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('CAD download failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback(`CAD Error: ${err.message}`);
    }
  };

  const handleConsumeStock = async (materialId) => {
    try {
      await apiFetch(`/api/inventory/materials/${materialId}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ quantity_delta: -5 }),
      });
      realtimeBus.publishLocal('INVENTORY_UPDATED', { materialId });
      setFeedback('Shop-floor stock deduction recorded.');
      loadData();
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const employeeSidebarGroups = [
    {
      heading: 'SHOP-FLOOR WORKSPACE',
      items: [
        { key: 'jobs', label: 'Assigned Shop-Floor Jobs', icon: 'bi-hammer', badge: jobs.length },
        { key: 'qc', label: 'Stage & QC Updates', icon: 'bi-sliders' },
        { key: 'issues', label: 'Reported Shop Issues', icon: 'bi-exclamation-triangle' },
        { key: 'materials', label: 'Raw Material Issue', icon: 'bi-boxes', badge: materials.length },
        { key: 'profile', label: 'Profile & Password', icon: 'bi-person-gear' },
      ],
    },
  ];

  const activeEmpTabLabel =
    employeeSidebarGroups
      .flatMap((g) => g.items)
      .find((item) => item.key === tab)?.label || 'Assigned Shop-Floor Jobs';

  return (
    <div className="kpc-portal-layout">
      <Sidebar
        mode="portal"
        role="EMPLOYEE"
        user={user}
        activeKey={tab}
        onSelect={handleSelectTab}
        groups={employeeSidebarGroups}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={onCloseMobileSidebar}
        onGoPublicHome={onGoPublicHome}
        onLogout={onLogout}
      />
      <div className="kpc-portal-main">
        <div className="kpc-portal-breadcrumb d-flex flex-wrap justify-content-between align-items-center gap-2 px-3 py-2 mb-3 bg-white border rounded-3 shadow-sm">
          <div className="d-flex align-items-center gap-2 small">
            <span className="text-muted fw-semibold">Workshop Floor</span>
            <span className="text-muted">/</span>
            <span className="fw-bold text-kpc-slate">{activeEmpTabLabel}</span>
            <span className="text-muted d-none d-md-inline">
              &middot; {user.full_name} ({user.department || 'CNC & Pattern Fabrication'})
            </span>
          </div>
          <span className="badge bg-light text-kpc-slate border font-mono px-2 py-1">
            Active Jobs: {jobs.length}
          </span>
        </div>

      {connError && (
        <div className="alert alert-warning py-2 small d-flex justify-content-between align-items-center">
          <span><i className="bi bi-wifi-off me-2"></i>Shop-floor service temporarily unreachable.</span>
          <button className="btn btn-sm btn-kpc-cobalt" onClick={loadData}>
            <i className="bi bi-arrow-clockwise me-1"></i>Reconnect
          </button>
        </div>
      )}

      {feedback && (
        <div className="alert alert-info py-2 small d-flex justify-content-between align-items-center">
          <span>{feedback}</span>
          <button className="btn-close btn-sm" onClick={() => setFeedback('')}></button>
        </div>
      )}

      {(tab === 'jobs' || tab === 'qc' || tab === 'issues') && (
        <div className="row g-4">
          <div className="col-lg-4">
            <div className="kpc-card p-3">
              <h6 className="fw-bold text-kpc-slate mb-3">Assigned Pattern Work Orders</h6>
              {jobs.length === 0 ? (
                <div className="text-muted small">No jobs currently assigned to you.</div>
              ) : (
                <div className="list-group">
                  {jobs.map((j) => (
                    <button
                      key={j.id}
                      className={`list-group-item list-group-item-action ${selectedJob?.id === j.id ? 'active bg-kpc-slate border-0' : ''}`}
                      onClick={() => {
                        setSelectedJob(j);
                        setStage(j.current_stage);
                        setProgress(j.progress_percent);
                      }}
                    >
                      <div className="d-flex justify-content-between align-items-center">
                        <strong className="font-mono">{j.job_code}</strong>
                        <span className="badge bg-kpc-cobalt font-mono">{j.progress_percent}%</span>
                      </div>
                      <div className="fw-bold small mt-1">{j.title}</div>
                      <div className="font-mono" style={{ fontSize: '0.73rem', opacity: 0.85 }}>
                        {j.order_number} | {j.customer_company}
                      </div>
                      <div style={{ fontSize: '0.72rem', opacity: 0.8 }}>
                        Stage: {STAGE_LABEL_MAP[j.current_stage] || j.current_stage}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="col-lg-8">
            {selectedJob ? (
              <div className="d-grid gap-3">
                <ProductionTracker job={selectedJob} />

                <div className="kpc-card p-3">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <h6 className="fw-bold text-kpc-slate mb-0">Customer CAD Drawings &amp; Instructions</h6>
                    <div className="d-flex align-items-center gap-2">
                      <span className="badge bg-light text-dark border font-mono">
                        Target: {selectedJob.target_end_date || 'N/A'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-kpc-amber fw-semibold"
                        onClick={() => setJobCardModalJob(selectedJob)}
                      >
                        <i className="bi bi-printer me-1"></i>Print Shop-Floor Job Card
                      </button>
                    </div>
                  </div>
                  <p className="small bg-light p-2 rounded border mb-2">
                    <strong>Shop Instructions:</strong> {selectedJob.instructions || 'Follow standard ISO 2768 pattern tolerances.'}
                  </p>
                  <div className="d-flex flex-wrap gap-2">
                    {selectedJob.rfq_documents && selectedJob.rfq_documents.length > 0 ? (
                      selectedJob.rfq_documents.map((doc) => (
                        <div key={doc.id} className="btn-group btn-group-sm">
                          <button
                            className="btn btn-outline-kpc-cobalt"
                            onClick={() => setPreviewDoc({ doc, title: selectedJob.title })}
                          >
                            <i className="bi bi-eye me-1"></i>Preview {doc.file_name}
                          </button>
                          <button
                            className="btn btn-outline-kpc-slate"
                            onClick={() => handleDownloadCad(doc)}
                          >
                            <i className="bi bi-download"></i>
                          </button>
                        </div>
                      ))
                    ) : !selectedJob.external_cad_url ? (
                      <span className="small text-muted">Standard catalogue pattern specification.</span>
                    ) : null}
                    {selectedJob.external_cad_url && (
                      <a
                        href={selectedJob.external_cad_url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm btn-outline-primary fw-semibold"
                      >
                        <i className="bi bi-cloud-arrow-down me-1"></i>Open Cloud CAD Link
                      </a>
                    )}
                  </div>
                </div>

                <div className="row g-3">
                  {tab !== 'issues' && (
                    <div className={tab === 'qc' ? 'col-12' : 'col-md-7'}>
                    <form onSubmit={(e) => handleStageUpdate(e, false)} className="kpc-card p-3 h-100">
                      <h6 className="fw-bold text-kpc-slate mb-3">
                        <i className="bi bi-sliders text-kpc-cobalt me-1"></i>Update Production Stage &amp; Progress
                      </h6>
                      <div className="mb-2">
                        <label className="form-label small fw-semibold">Lifecycle Stage</label>
                        <select
                          className="form-select form-select-sm"
                          value={stage}
                          onChange={(e) => {
                            const nextStage = e.target.value;
                            setStage(nextStage);
                            const found = PRODUCTION_STAGES.find((s) => s.key === nextStage);
                            if (found) setProgress(found.pct);
                          }}
                        >
                          {PRODUCTION_STAGES.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.label} ({s.pct}%)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="mb-2">
                        <label className="form-label small fw-semibold">
                          Completion Progress: <span className="text-kpc-cobalt font-mono">{progress}%</span>
                        </label>
                        <input
                          type="range"
                          className="form-range"
                          min="0"
                          max="100"
                          value={progress}
                          onChange={(e) => setProgress(Number(e.target.value))}
                        />
                      </div>
                      <div className="mb-2">
                        <label className="form-label small fw-semibold">Shop-Floor Remarks</label>
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="e.g. CMM check passed ±0.05mm, epoxy coat applied"
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          required
                        />
                      </div>
                      <div className="mb-2">
                        <label className="form-label small fw-semibold">
                          Raw Material Consumed (Optional &mdash; Auto-Deducts Store Stock)
                        </label>
                        <div className="row g-2">
                          <div className="col-8">
                            <select
                              className="form-select form-select-sm"
                              value={consumedMaterialId}
                              onChange={(e) => setConsumedMaterialId(e.target.value)}
                            >
                              <option value="">None (No material deduction this step)</option>
                              {materials.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.quantity_on_hand} {m.unit} avail.)
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-4">
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              className="form-control form-control-sm font-mono"
                              placeholder="Qty"
                              value={consumedQty}
                              onChange={(e) => setConsumedQty(e.target.value)}
                              disabled={!consumedMaterialId}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="mb-3">
                        <label className="form-label small fw-semibold">Inspection Photo (Optional)</label>
                        <input
                          type="file"
                          className="form-control form-control-sm"
                          accept="image/*"
                          onChange={(e) => setPhoto(e.target.files[0] || null)}
                        />
                      </div>
                      <div className="d-flex gap-2">
                        <button type="submit" className="btn btn-sm btn-kpc-cobalt flex-grow-1">
                          Broadcast Live Update
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-success"
                          onClick={(e) => handleStageUpdate(e, true)}
                        >
                          Mark 100% Complete
                        </button>
                      </div>
                    </form>
                  </div>
                  )}

                  {tab !== 'qc' && (
                    <div className={tab === 'issues' ? 'col-12' : 'col-md-5'}>
                    <form onSubmit={handleReportIssue} className="kpc-card p-3 h-100">
                      <h6 className="fw-bold text-kpc-slate mb-3">
                        <i className="bi bi-exclamation-triangle text-kpc-amber me-1"></i>Report Issue / Delay
                      </h6>
                      <div className="mb-2">
                        <input
                          type="text"
                          className="form-control form-control-sm"
                          placeholder="Issue Title (e.g. Tool breakage / Material defect)"
                          value={issueForm.title}
                          onChange={(e) => setIssueForm({ ...issueForm, title: e.target.value })}
                          required
                        />
                      </div>
                      <div className="row g-2 mb-2">
                        <div className="col-6">
                          <select
                            className="form-select form-select-sm"
                            value={issueForm.severity}
                            onChange={(e) => setIssueForm({ ...issueForm, severity: e.target.value })}
                          >
                            <option value="LOW">LOW</option>
                            <option value="MEDIUM">MEDIUM</option>
                            <option value="HIGH">HIGH</option>
                          </select>
                        </div>
                        <div className="col-6">
                          <input
                            type="number"
                            min="0"
                            className="form-control form-control-sm"
                            placeholder="Delay (days)"
                            value={issueForm.delay_days}
                            onChange={(e) => setIssueForm({ ...issueForm, delay_days: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="mb-3">
                        <textarea
                          rows="3"
                          className="form-control form-control-sm"
                          placeholder="Describe root cause & required support..."
                          value={issueForm.description}
                          onChange={(e) => setIssueForm({ ...issueForm, description: e.target.value })}
                          required
                        ></textarea>
                      </div>
                      <button type="submit" className="btn btn-sm btn-outline-danger w-100">
                        Report Issue to Admin
                      </button>
                    </form>
                  </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="kpc-card p-5 text-center text-muted">Select an assigned job to update progress.</div>
            )}
          </div>
        </div>
      )}

      {tab === 'materials' && (
        <div className="kpc-card p-3">
          <h6 className="fw-bold text-kpc-slate mb-3">Odhav Unit-1 Raw Material Availability</h6>
          <div className="table-responsive">
            <table className="table table-hover table-sm align-middle">
              <thead className="table-light">
                <tr>
                  <th>Code</th>
                  <th>Material</th>
                  <th>Category</th>
                  <th>On Hand</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Shop Issue</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((m) => (
                  <tr key={m.id}>
                    <td><span className="badge bg-kpc-slate font-mono">{m.code}</span></td>
                    <td className="fw-semibold">{m.name}</td>
                    <td>{m.category}</td>
                    <td className="font-mono">{m.quantity_on_hand} {m.unit}</td>
                    <td>{m.warehouse_location}</td>
                    <td>
                      {m.is_low_stock ? (
                        <span className="badge bg-danger font-mono">Low Stock (&le; {m.reorder_level})</span>
                      ) : (
                        <span className="badge bg-success">Healthy</span>
                      )}
                    </td>
                    <td>
                      <button
                        className="btn btn-sm btn-outline-kpc-slate"
                        onClick={() => handleConsumeStock(m.id)}
                      >
                        Issue -5 {m.unit}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'profile' && (
        <div className="row g-4">
          <div className="col-md-5">
            <div className="kpc-card p-4 h-100">
              <span className="badge bg-kpc-slate font-mono mb-2">WORKSHOP ENGINEER PROFILE</span>
              <h5 className="fw-bold text-kpc-slate mb-3">{user.full_name}</h5>
              <div className="small d-grid gap-2">
                <div><strong>Email:</strong> <span className="font-mono">{user.email}</span></div>
                <div><strong>Department / Bay:</strong> {user.department || 'CNC & Pattern Fabrication'}</div>
                <div><strong>Role:</strong> <span className="badge bg-kpc-cobalt font-mono">{user.role_name}</span></div>
                <div><strong>Unit Location:</strong> L/564, G.I.D.C. Estate, Odhav, Ahmedabad</div>
              </div>
            </div>
          </div>
          <div className="col-md-7">
            <ChangePasswordCard />
          </div>
        </div>
      )}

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
          onClose={() => setJobCardModalJob(null)}
        />
      )}
      </div>
    </div>
  );
}
