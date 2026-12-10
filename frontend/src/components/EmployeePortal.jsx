import React, { useEffect, useRef, useState } from 'react';
import { apiBootstrapOnce, apiFetch, getTabAuth } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile } from '../utils/imageCompressor';
import {
  findFirstFieldError,
  sanitizeMobileDigits,
  validateIndianPhone,
  validateMinLength,
  validateNumberRange,
} from '../utils/validators';
import CADPreviewModal from './CADPreviewModal';
import ChangePasswordCard from './ChangePasswordCard';
import FieldErrorBubble from './FieldErrorBubble';
import JobCardModal from './JobCardModal';
import Sidebar from './Sidebar';
import SubTabBar from './SubTabBar';

function formatShortDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getJobSimpleStatus(job) {
  if (job?.simple_status) return job.simple_status;
  if (job?.status === 'COMPLETED' || job?.completed_at) return 'COMPLETED';
  if (job?.started_at || (job?.progress_percent || 0) >= 25) return 'PENDING';
  return 'NEW_INSTRUCTION';
}

export default function EmployeePortal({
  user,
  companyInfo = null,
  initialBootstrap = null,
  refreshTrigger,
  requestedTab,
  onTabChange,
  onNotificationsSync,
  onUserUpdated,
  sidebarCollapsed = false,
  mobileSidebarOpen = false,
  onCloseMobileSidebar,
  onGoPublicHome,
  onLogout,
}) {
  const [tab, setTab] = useState(requestedTab?.tab || 'jobs');
  const [jobSubTab, setJobSubTab] = useState('active');
  const [jobs, setJobs] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [jobDrafts, setJobDrafts] = useState({});
  const [issueOpenJobId, setIssueOpenJobId] = useState(null);
  const [issueForm, setIssueForm] = useState({ title: '', severity: 'MEDIUM', description: '', delay_days: 0 });
  const [busyJobId, setBusyJobId] = useState(null);
  const [issueQtyMap, setIssueQtyMap] = useState({});
  const [feedback, setFeedback] = useState('');
  const [connError, setConnError] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [jobCardModalJob, setJobCardModalJob] = useState(null);
  const [ownProfile, setOwnProfile] = useState({
    full_name: user?.full_name || '',
    phone: sanitizeMobileDigits(user?.phone || ''),
    department: user?.department || 'CNC & Pattern Fabrication',
  });
  const [savingOwnProfile, setSavingOwnProfile] = useState(false);
  const [issueErrors, setIssueErrors] = useState({});
  const [profileErrors, setProfileErrors] = useState({});
  const [completeErrors, setCompleteErrors] = useState({});
  const profileFormRef = useRef(null);
  const issueFormRef = useRef(null);
  const hasLoadedRef = useRef(false);
  const lastBootstrapRef = useRef(null);
  const lastRefreshRef = useRef(refreshTrigger);

  const handleSelectTab = (nextTab) => {
    setTab(nextTab);
    onTabChange?.(nextTab);
  };

  useEffect(() => {
    if (requestedTab?.tab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);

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

  const getDraft = (jobId) =>
    jobDrafts[jobId] || { remarks: '', consumedMaterialId: '', consumedQty: '', photo: null };

  const setDraftField = (jobId, patch) => {
    setJobDrafts((prev) => ({
      ...prev,
      [jobId]: { ...getDraft(jobId), ...patch },
    }));
  };

  const handleStartWork = async (job) => {
    setFeedback('');
    setBusyJobId(job.id);
    try {
      const res = await apiFetch(`/api/orders/jobs/${job.id}/start`, { method: 'POST' });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', res);
      setFeedback(`Work started on ${job.job_code} — Status is now PENDING (Work in Progress).`);
      await loadData(true);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleMarkCompleted = async (e, job) => {
    e.preventDefault();
    setFeedback('');
    setCompleteErrors({});
    const draft = getDraft(job.id);
    if (draft.consumedMaterialId) {
      const qtyErr = validateNumberRange(draft.consumedQty, 'Material Qty Used', { min: 0.01 });
      if (qtyErr) {
        setCompleteErrors({ [job.id]: { consumedQty: qtyErr } });
        e.currentTarget?.querySelector?.('[data-field="consumedQty"]')?.focus();
        return;
      }
      const mat = materials.find((m) => String(m.id) === String(draft.consumedMaterialId));
      if (mat && Number(draft.consumedQty) > Number(mat.quantity_on_hand || 0)) {
        setCompleteErrors({
          [job.id]: { consumedQty: `Insufficient stock (Available: ${mat.quantity_on_hand} ${mat.unit}).` },
        });
        e.currentTarget?.querySelector?.('[data-field="consumedQty"]')?.focus();
        return;
      }
    }
    setBusyJobId(job.id);
    const fd = new FormData();
    fd.append(
      'remarks',
      (draft.remarks || '').trim() || 'Pattern fabrication and workshop quality check completed.'
    );
    if (draft.consumedMaterialId && Number(draft.consumedQty) > 0) {
      fd.append('consumed_material_id', String(draft.consumedMaterialId));
      fd.append('consumed_qty', String(draft.consumedQty));
    }
    try {
      if (draft.photo) {
        const compressedPhoto = await compressImageFile(draft.photo);
        fd.append('photo', compressedPhoto);
      }
      const res = await apiFetch(`/api/orders/jobs/${job.id}/complete`, {
        method: 'POST',
        body: fd,
      });
      realtimeBus.publishLocal('PRODUCTION_UPDATED', res);
      if (res.consumed_material_name) {
        realtimeBus.publishLocal('INVENTORY_UPDATED', res);
      }
      setDraftField(job.id, { remarks: '', consumedMaterialId: '', consumedQty: '', photo: null });
      const stockNote = res.consumed_material_name
        ? ` | Deducted ${res.consumed_qty} ${res.consumed_unit || ''} ${res.consumed_material_name} (Remaining: ${res.remaining_stock}${res.is_low_stock ? ' LOW STOCK!' : ''})`
        : '';
      setFeedback(`${res.job_code} marked COMPLETED${stockNote} — moved to Completed Work History.`);
      await loadData(true);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleReportIssue = async (e, jobId) => {
    e.preventDefault();
    const firstErr = findFirstFieldError(
      [
        { field: 'title', error: validateMinLength(issueForm.title, 3, 'Issue Title') },
        { field: 'delay_days', error: validateNumberRange(issueForm.delay_days ?? 0, 'Delay Days', { min: 0, max: 365 }) },
        { field: 'description', error: validateMinLength(issueForm.description, 5, 'Issue Description') },
      ],
      issueFormRef
    );
    if (firstErr) {
      setIssueErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setIssueErrors({});
    try {
      const res = await apiFetch(`/api/orders/jobs/${jobId}/issues`, {
        method: 'POST',
        body: JSON.stringify({
          ...issueForm,
          title: issueForm.title.trim(),
          description: issueForm.description.trim(),
          delay_days: Number(issueForm.delay_days) || 0,
        }),
      });
      realtimeBus.publishLocal('PRODUCTION_ISSUE', res);
      setIssueForm({ title: '', severity: 'MEDIUM', description: '', delay_days: 0 });
      setIssueOpenJobId(null);
      setFeedback('Help request / shop-floor issue sent to Admin.');
      await loadData(true);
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
    const rawQty = Number(issueQtyMap[materialId]);
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      setFeedback('Error: Enter a valid quantity greater than 0 to issue stock.');
      return;
    }
    const mat = materials.find((m) => m.id === materialId);
    if (mat && rawQty > Number(mat.quantity_on_hand || 0)) {
      setFeedback(`Error: Requested ${rawQty} ${mat.unit} exceeds available stock (${mat.quantity_on_hand} ${mat.unit}).`);
      return;
    }
    const qty = rawQty;
    try {
      await apiFetch(`/api/inventory/materials/${materialId}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ quantity_delta: -qty }),
      });
      realtimeBus.publishLocal('INVENTORY_UPDATED', { materialId });
      setFeedback(`Shop-floor stock deduction (-${qty}) recorded.`);
      loadData(true);
    } catch (err) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const activeJobs = jobs.filter((j) => getJobSimpleStatus(j) !== 'COMPLETED');
  const completedJobs = jobs.filter((j) => getJobSimpleStatus(j) === 'COMPLETED');
  const allIssues = jobs.flatMap((j) =>
    (j.issues || []).map((iss) => ({ ...iss, job_code: j.job_code, job_title: j.title }))
  );

  const employeeSidebarGroups = [
    {
      heading: 'SHOP-FLOOR WORKSPACE',
      items: [
        { key: 'jobs', label: 'Workshop Tasks & History', icon: 'bi-hammer', badge: activeJobs.length },
        { key: 'issues', label: 'Reported Shop Issues', icon: 'bi-exclamation-triangle', badge: allIssues.filter((i) => i.status === 'OPEN').length },
        { key: 'materials', label: 'Raw Material Issue', icon: 'bi-boxes', badge: materials.length },
        { key: 'profile', label: 'Profile & Password', icon: 'bi-person-gear' },
      ],
    },
  ];

  const activeEmpTabLabel =
    employeeSidebarGroups
      .flatMap((g) => g.items)
      .find((item) => item.key === tab)?.label || 'Workshop Tasks & History';

  return (
    <div className="kpc-portal-layout">
      <Sidebar
        mode="portal"
        role="EMPLOYEE"
        user={user}
        companyInfo={companyInfo}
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
          <div className="d-flex align-items-center gap-2">
            <span className="badge bg-warning text-dark font-mono px-2 py-1">
              Active / Pending: {activeJobs.length}
            </span>
            <span className="badge bg-success font-mono px-2 py-1">
              Completed: {completedJobs.length}
            </span>
          </div>
        </div>

        {connError && (
          <div className="alert alert-warning py-2 small d-flex justify-content-between align-items-center">
            <span><i className="bi bi-wifi-off me-2"></i>Shop-floor service temporarily unreachable.</span>
            <button className="btn btn-sm btn-kpc-cobalt" onClick={() => loadData(true)}>
              <i className="bi bi-arrow-clockwise me-1"></i>Reconnect
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`alert ${
              /error|invalid|must be|enter a valid|required|insufficient|exceeds/i.test(feedback)
                ? 'alert-danger'
                : 'alert-info'
            } py-2 small d-flex justify-content-between align-items-center`}
          >
            <span>{feedback}</span>
            <button className="btn-close btn-sm" onClick={() => setFeedback('')}></button>
          </div>
        )}

        {tab === 'jobs' && (
          <div className="d-grid gap-3">
            <SubTabBar
              tabs={[
                { key: 'active', label: 'Active / Pending Workshop Tasks', icon: 'bi-hammer', badge: activeJobs.length },
                { key: 'completed', label: 'Completed Work History', icon: 'bi-check2-circle', badge: completedJobs.length },
              ]}
              activeKey={jobSubTab}
              onChange={setJobSubTab}
            />

            {/* TOP SECTION: Active / Pending Workshop Tasks */}
            {jobSubTab === 'active' && (
            <div>
              <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
                <h5 className="fw-bold text-kpc-slate mb-0">
                  <i className="bi bi-hammer text-kpc-amber me-2"></i>
                  Active / Pending Workshop Tasks ({activeJobs.length})
                </h5>
                <span className="small text-muted">
                  Step 1: Start Work &rarr; Step 2: Mark Work Completed when pattern passes shop QC
                </span>
              </div>

              {activeJobs.length === 0 ? (
                <div className="kpc-card p-4 text-center text-muted">
                  All assigned jobs are completed! New work instructions from Admin will appear here automatically.
                </div>
              ) : (
                <div className="d-grid gap-3">
                  {activeJobs.map((job) => {
                    const simpleStatus = getJobSimpleStatus(job);
                    const draft = getDraft(job.id);
                    const isBusy = busyJobId === job.id;
                    const sizeText =
                      job.length_mm && job.width_mm && job.height_mm
                        ? `${job.length_mm} × ${job.width_mm} × ${job.height_mm} mm`
                        : 'As per standard spec';

                    return (
                      <div key={job.id} className="kpc-card p-3 p-md-4 border-start border-4 border-primary">
                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 pb-2 border-bottom mb-3">
                          <div>
                            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                              <span className="badge bg-kpc-slate font-mono">{job.job_code}</span>
                              {simpleStatus === 'NEW_INSTRUCTION' ? (
                                <span className="badge bg-kpc-cobalt font-mono px-2 py-1">
                                  NEW INSTRUCTION
                                </span>
                              ) : (
                                <span className="badge bg-warning text-dark font-mono px-2 py-1">
                                  &#9203; PENDING (Work in Progress)
                                </span>
                              )}
                              <span className="badge bg-light text-dark border font-mono">
                                Target: {job.target_end_date || 'N/A'}
                              </span>
                            </div>
                            <h5 className="fw-bold text-kpc-slate mb-0">{job.title}</h5>
                            <div className="small text-muted mt-1">
                              Material: <strong>{job.material_preference || 'Standard Grade'}</strong> | Fabrication Size:{' '}
                              <span className="font-mono text-dark fw-semibold">{sizeText}</span> | Workstation: {job.workstation}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-kpc-amber fw-semibold"
                            onClick={() => setJobCardModalJob(job)}
                          >
                            <i className="bi bi-printer me-1"></i>Print Job Card
                          </button>
                        </div>

                        {/* Highlighted Admin Instructions Box */}
                        <div className="p-3 rounded mb-3 border border-warning bg-warning bg-opacity-10">
                          <div className="small fw-bold text-kpc-slate mb-1">
                            &#128203; Admin Instructions
                          </div>
                          <div className="small text-dark">
                            {job.instructions || 'Follow standard pattern tolerances, draft angles, and smooth workshop finish.'}
                          </div>
                          {job.rfq_notes && (
                            <div className="small text-muted mt-1">
                              <strong>Customer Notes:</strong> {job.rfq_notes}
                            </div>
                          )}
                        </div>

                        {/* Drawings / Attachments */}
                        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
                          {job.rfq_documents && job.rfq_documents.length > 0 ? (
                            job.rfq_documents.map((doc) => (
                              <div key={doc.id} className="btn-group btn-group-sm">
                                <button
                                  type="button"
                                  className="btn btn-outline-kpc-cobalt"
                                  onClick={() => setPreviewDoc({ doc, title: job.title })}
                                >
                                  <i className="bi bi-eye me-1"></i>Preview {doc.file_name}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline-kpc-slate"
                                  onClick={() => handleDownloadCad(doc)}
                                  title="Download Drawing"
                                >
                                  <i className="bi bi-download"></i>
                                </button>
                              </div>
                            ))
                          ) : !job.external_cad_url ? (
                            <span className="small text-muted">Standard catalogue pattern specification.</span>
                          ) : null}
                          {job.external_cad_url && (
                            <a
                              href={job.external_cad_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-sm btn-outline-primary fw-semibold"
                            >
                              <i className="bi bi-cloud-arrow-down me-1"></i>Open Cloud CAD Link
                            </a>
                          )}
                        </div>

                        {/* Workflow Action Area */}
                        {simpleStatus === 'NEW_INSTRUCTION' ? (
                          <div className="d-flex flex-wrap align-items-center gap-2 pt-2 border-top">
                            <button
                              type="button"
                              className="btn btn-kpc-cobalt fw-bold px-4"
                              disabled={isBusy}
                              onClick={() => handleStartWork(job)}
                            >
                              {isBusy ? 'Starting...' : '▶ Start Work'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger ms-auto"
                              onClick={() => setIssueOpenJobId(issueOpenJobId === job.id ? null : job.id)}
                            >
                              <i className="bi bi-exclamation-triangle me-1"></i>Need Help / Report Issue
                            </button>
                          </div>
                        ) : (
                          <form noValidate onSubmit={(e) => handleMarkCompleted(e, job)} className="p-3 bg-light rounded border">
                            <div className="row g-2 align-items-end">
                              <div className="col-md-4">
                                <label className="form-label small fw-semibold mb-1">Optional Note</label>
                                <input
                                  type="text"
                                  className="form-control form-control-sm"
                                  placeholder="e.g. Ready and smooth finished"
                                  value={draft.remarks}
                                  onChange={(e) => setDraftField(job.id, { remarks: e.target.value })}
                                />
                              </div>
                              <div className="col-md-3">
                                <label className="form-label small fw-semibold mb-1">Material Used (Optional)</label>
                                <select
                                  className="form-select form-select-sm"
                                  value={draft.consumedMaterialId}
                                  onChange={(e) => setDraftField(job.id, { consumedMaterialId: e.target.value })}
                                >
                                  <option value="">None</option>
                                  {materials.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name} ({m.quantity_on_hand} {m.unit})
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="col-6 col-md-2 kpc-field-wrap">
                                <label className="form-label small fw-semibold mb-1">Qty Used</label>
                                <input
                                  data-field="consumedQty"
                                  type="number"
                                  min="0"
                                  step="0.1"
                                  className={`form-control form-control-sm font-mono ${completeErrors[job.id]?.consumedQty ? 'is-invalid' : ''}`}
                                  placeholder="Qty"
                                  value={draft.consumedQty}
                                  onChange={(e) => {
                                    setDraftField(job.id, { consumedQty: e.target.value });
                                    if (completeErrors[job.id]?.consumedQty) setCompleteErrors({});
                                  }}
                                  disabled={!draft.consumedMaterialId}
                                />
                                <FieldErrorBubble message={completeErrors[job.id]?.consumedQty} />
                              </div>
                              <div className="col-6 col-md-3">
                                <label className="form-label small fw-semibold mb-1">Finished Photo (Optional)</label>
                                <input
                                  type="file"
                                  className="form-control form-control-sm"
                                  accept="image/*"
                                  onChange={(e) => setDraftField(job.id, { photo: e.target.files[0] || null })}
                                />
                              </div>
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-2 mt-3">
                              <button
                                type="submit"
                                className="btn btn-success fw-bold px-4"
                                disabled={isBusy}
                              >
                                {isBusy ? 'Saving...' : '✅ Mark Work Completed'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger ms-auto"
                                onClick={() => setIssueOpenJobId(issueOpenJobId === job.id ? null : job.id)}
                              >
                                <i className="bi bi-exclamation-triangle me-1"></i>Need Help / Report Issue
                              </button>
                            </div>
                          </form>
                        )}

                        {issueOpenJobId === job.id && (
                          <form ref={issueFormRef} noValidate onSubmit={(e) => handleReportIssue(e, job.id)} className="mt-3 p-3 border border-danger rounded bg-white">
                            <div className="fw-bold small text-danger mb-2">Report Shop Issue to Admin</div>
                            <div className="row g-2 mb-2">
                              <div className="col-md-6 kpc-field-wrap">
                                <input
                                  data-field="title"
                                  type="text"
                                  className={`form-control form-control-sm ${issueErrors.title ? 'is-invalid' : ''}`}
                                  placeholder="What problem happened? (e.g. Wood crack / Missing spec)"
                                  value={issueForm.title}
                                  onChange={(e) => {
                                    setIssueForm({ ...issueForm, title: e.target.value });
                                    if (issueErrors.title) setIssueErrors({});
                                  }}
                                  required
                                />
                                <FieldErrorBubble message={issueErrors.title} />
                              </div>
                              <div className="col-6 col-md-3">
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
                              <div className="col-6 col-md-3 kpc-field-wrap">
                                <input
                                  data-field="delay_days"
                                  type="number"
                                  min="0"
                                  className={`form-control form-control-sm ${issueErrors.delay_days ? 'is-invalid' : ''}`}
                                  placeholder="Delay days"
                                  value={issueForm.delay_days}
                                  onChange={(e) => {
                                    setIssueForm({ ...issueForm, delay_days: e.target.value });
                                    if (issueErrors.delay_days) setIssueErrors({});
                                  }}
                                />
                                <FieldErrorBubble message={issueErrors.delay_days} />
                              </div>
                            </div>
                            <div className="kpc-field-wrap mb-2">
                              <textarea
                                data-field="description"
                                rows="2"
                                className={`form-control form-control-sm ${issueErrors.description ? 'is-invalid' : ''}`}
                                placeholder="Describe what help is needed from Admin..."
                                value={issueForm.description}
                                onChange={(e) => {
                                  setIssueForm({ ...issueForm, description: e.target.value });
                                  if (issueErrors.description) setIssueErrors({});
                                }}
                                required
                              ></textarea>
                              <FieldErrorBubble message={issueErrors.description} />
                            </div>
                            <div className="d-flex gap-2">
                              <button type="submit" className="btn btn-sm btn-danger">Send Help Request</button>
                              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => { setIssueOpenJobId(null); setIssueErrors({}); }}>Cancel</button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* BOTTOM SECTION: RentShield-Style Completed Work History */}
            {jobSubTab === 'completed' && (
            <div className="kpc-card p-3 p-md-4">
              <div className="d-flex flex-wrap justify-content-between align-items-center border-bottom pb-2 mb-3 gap-2">
                <h5 className="fw-bold text-kpc-slate mb-0">
                  <i className="bi bi-check2-circle text-success me-2"></i>
                  Completed Work History ({completedJobs.length})
                </h5>
                <span className="small text-muted">Permanent shop-floor completion record</span>
              </div>

              {completedJobs.length === 0 ? (
                <div className="text-muted small py-3 text-center">
                  No completed jobs recorded yet. Finished work moves here automatically.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-hover align-middle small mb-0">
                    <thead className="table-light">
                      <tr>
                        <th style={{ minWidth: '110px' }}>Job #</th>
                        <th style={{ minWidth: '190px' }}>Pattern Name</th>
                        <th style={{ minWidth: '200px' }}>Admin Instruction Summary</th>
                        <th style={{ minWidth: '140px' }}>Material Used</th>
                        <th style={{ minWidth: '110px' }}>Started</th>
                        <th style={{ minWidth: '110px' }}>Completed</th>
                        <th style={{ minWidth: '150px' }}>Photo / Job-Card</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completedJobs.map((j) => {
                        const latestPhotoUpdate = (j.updates || []).find((u) => u.photo_path);
                        return (
                          <tr key={j.id}>
                            <td className="fw-bold text-kpc-slate font-mono">{j.job_code}</td>
                            <td>
                              <div className="fw-semibold text-kpc-slate">{j.title}</div>
                              <div className="text-muted font-mono" style={{ fontSize: '0.72rem' }}>
                                {j.order_number}
                              </div>
                            </td>
                            <td className="text-muted">
                              {j.instructions || 'Standard workshop fabrication instructions'}
                            </td>
                            <td className="font-mono">
                              {j.consumed_materials_summary || 'Standard Issue'}
                            </td>
                            <td className="font-mono">{formatShortDate(j.started_at || j.start_date)}</td>
                            <td className="font-mono">{formatShortDate(j.completed_at)}</td>
                            <td>
                              <div className="d-flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-kpc-slate py-0 px-2"
                                  onClick={() => setJobCardModalJob(j)}
                                >
                                  <i className="bi bi-printer me-1"></i>Job Card
                                </button>
                                {latestPhotoUpdate?.photo_path && (
                                  <a
                                    href={latestPhotoUpdate.photo_path}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2"
                                  >
                                    <i className="bi bi-camera me-1"></i>Photo
                                  </a>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="badge bg-success font-mono">COMPLETED</span>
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
        )}

        {tab === 'issues' && (
          <div className="kpc-card p-3 p-md-4">
            <h5 className="fw-bold text-kpc-slate border-bottom pb-2 mb-3">
              Reported Shop Issues ({allIssues.length})
            </h5>
            {allIssues.length === 0 ? (
              <div className="text-muted small py-3 text-center">No workshop issues reported.</div>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover align-middle small">
                  <thead className="table-light">
                    <tr>
                      <th>Job #</th>
                      <th>Issue Title</th>
                      <th>Severity</th>
                      <th>Details</th>
                      <th>Status</th>
                      <th>Admin Resolution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allIssues.map((iss) => (
                      <tr key={iss.id}>
                        <td className="font-mono fw-bold">{iss.job_code}</td>
                        <td className="fw-semibold">{iss.title}</td>
                        <td><span className="badge bg-warning text-dark">{iss.severity}</span></td>
                        <td>{iss.description}</td>
                        <td>
                          <span className={`badge ${iss.status === 'RESOLVED' ? 'bg-success' : 'bg-danger'}`}>
                            {iss.status}
                          </span>
                        </td>
                        <td className="text-muted">
                          {iss.resolution_notes ? (
                            <span className="text-success fw-semibold">{iss.resolution_notes}</span>
                          ) : (
                            'Pending Admin Review'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'materials' && (
          <div className="kpc-card p-3">
            <h6 className="fw-bold text-kpc-slate mb-3">Odhav Unit-1 Raw Material Availability</h6>
            {materials.length === 0 ? (
              <div className="p-4 text-center border rounded bg-light text-muted small">
                <i className="bi bi-boxes fs-4 d-block mb-2 text-kpc-slate"></i>
                No raw materials configured in Odhav Store yet. Ask Admin to add workshop timber, alloy, or resin stock.
              </div>
            ) : (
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
                        <div className="d-flex align-items-center gap-1">
                          <input
                            type="number"
                            min="0.5"
                            step="0.5"
                            className="form-control form-control-sm font-mono"
                            style={{ width: '70px' }}
                            value={issueQtyMap[m.id] ?? 5}
                            onChange={(e) => setIssueQtyMap((prev) => ({ ...prev, [m.id]: e.target.value }))}
                            aria-label={`Quantity for ${m.name}`}
                          />
                          <button
                            className="btn btn-sm btn-outline-kpc-slate text-nowrap"
                            onClick={() => handleConsumeStock(m.id)}
                          >
                            Issue {m.unit}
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

        {tab === 'profile' && (
          <div className="row g-4">
            <div className="col-md-6">
              <form
                ref={profileFormRef}
                noValidate
                className="kpc-card p-4 h-100"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const firstErr = findFirstFieldError(
                    [
                      { field: 'full_name', error: validateMinLength(ownProfile.full_name, 2, 'Full Name') },
                      { field: 'phone', error: validateIndianPhone(ownProfile.phone, false, 'Mobile Phone') },
                    ],
                    profileFormRef
                  );
                  if (firstErr) {
                    setProfileErrors({ [firstErr.field]: firstErr.message });
                    return;
                  }
                  setProfileErrors({});
                  setSavingOwnProfile(true);
                  try {
                    const updated = await apiFetch('/api/auth/profile', {
                      method: 'PUT',
                      body: JSON.stringify({
                        ...ownProfile,
                        phone: sanitizeMobileDigits(ownProfile.phone) || '',
                      }),
                    });
                    onUserUpdated?.(updated);
                    setFeedback('Your craftsman profile details updated.');
                  } catch (err) {
                    setFeedback(`Profile Error: ${err.message}`);
                  } finally {
                    setSavingOwnProfile(false);
                  }
                }}
              >
                <span className="badge bg-kpc-slate font-mono mb-2">WORKSHOP CRAFTSMAN PROFILE</span>
                <h5 className="fw-bold text-kpc-slate mb-3">{user.full_name}</h5>
                <div className="small text-muted mb-3">
                  Email: <span className="font-mono">{user.email}</span> &bull; Role:{' '}
                  <span className="badge bg-kpc-cobalt font-mono">{user.role_name}</span>
                </div>
                <div className="d-grid gap-2 mb-3">
                  <div className="kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Full Name *</label>
                    <input
                      data-field="full_name"
                      type="text"
                      className={`form-control form-control-sm ${profileErrors.full_name ? 'is-invalid' : ''}`}
                      value={ownProfile.full_name}
                      onChange={(e) => {
                        setOwnProfile({ ...ownProfile, full_name: e.target.value });
                        if (profileErrors.full_name) setProfileErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={profileErrors.full_name} />
                  </div>
                  <div className="kpc-field-wrap">
                    <label className="form-label small fw-semibold mb-1">Mobile Phone</label>
                    <input
                      data-field="phone"
                      type="tel"
                      inputMode="numeric"
                      className={`form-control form-control-sm font-mono ${profileErrors.phone ? 'is-invalid' : ''}`}
                      placeholder="e.g. 8128884549"
                      value={ownProfile.phone}
                      onChange={(e) => {
                        setOwnProfile({ ...ownProfile, phone: sanitizeMobileDigits(e.target.value) });
                        if (profileErrors.phone) setProfileErrors({});
                      }}
                    />
                    <FieldErrorBubble message={profileErrors.phone} />
                  </div>
                  <div>
                    <label className="form-label small fw-semibold mb-1">Shop Bay / Department</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      value={ownProfile.department}
                      onChange={(e) => setOwnProfile({ ...ownProfile, department: e.target.value })}
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-sm btn-kpc-cobalt" disabled={savingOwnProfile}>
                  {savingOwnProfile ? 'Saving...' : 'Save My Profile'}
                </button>
              </form>
            </div>
            <div className="col-md-6">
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
            companyInfo={companyInfo}
            onClose={() => setJobCardModalJob(null)}
          />
        )}
      </div>
    </div>
  );
}
