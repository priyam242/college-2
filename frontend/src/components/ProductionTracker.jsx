import React from 'react';
import { PRODUCTION_STAGES, STAGE_LABEL_MAP } from '../constants';

export default function ProductionTracker({ job }) {
  if (!job) return null;
  const currentIdx = PRODUCTION_STAGES.findIndex((s) => s.key === job.current_stage);
  const currentStageLabel = STAGE_LABEL_MAP[job.current_stage] || job.current_stage;

  return (
    <div className="p-3 border rounded bg-white">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-2 gap-2">
        <div>
          <span className="badge bg-kpc-navy me-2">{job.job_code}</span>
          <strong className="text-kpc-navy">{job.title}</strong>
          <div className="small text-muted">
            Engineer: <strong>{job.assigned_employee_name || 'Pending Shop Allocation'}</strong> | Workstation: {job.workstation}
          </div>
        </div>
        <div className="text-end">
          <div className="fw-bold text-kpc-cobalt font-mono fs-5">{job.progress_percent}%</div>
          <span className="badge bg-light text-dark border font-mono">{currentStageLabel}</span>
        </div>
      </div>

      <div className="progress mb-3" style={{ height: '12px' }}>
        <div
          className="progress-bar progress-bar-striped progress-bar-animated bg-kpc-cobalt"
          role="progressbar"
          style={{ width: `${job.progress_percent}%` }}
        ></div>
      </div>

      <div className="stage-tracker-grid mb-3">
        {PRODUCTION_STAGES.map((st, idx) => {
          const isDone = idx < currentIdx || job.current_stage === 'ORDER_COMPLETED';
          const isCurrent = idx === currentIdx && job.current_stage !== 'ORDER_COMPLETED';
          return (
            <div
              key={st.key}
              className={`stage-node ${isDone ? 'done' : ''} ${isCurrent ? 'current' : ''}`}
            >
              <div>
                {isDone ? (
                  <i className="bi bi-check-circle-fill text-success"></i>
                ) : isCurrent ? (
                  <i className="bi bi-gear-wide-connected text-kpc-cobalt"></i>
                ) : (
                  <i className="bi bi-circle text-muted"></i>
                )}
              </div>
              <div className="mt-1">{st.short}</div>
            </div>
          );
        })}
      </div>

      {job.updates && job.updates.length > 0 && (
        <div className="border-top pt-2">
          <div className="small fw-bold text-kpc-navy mb-1">Live Shop-Floor Log</div>
          <div style={{ maxHeight: '140px', overflowY: 'auto' }}>
            {job.updates.map((u) => (
              <div key={u.id} className="d-flex justify-content-between align-items-start small py-1 border-bottom">
                <div>
                  <span className="badge bg-light text-kpc-navy border me-1">
                    {STAGE_LABEL_MAP[u.stage] || u.stage}
                  </span>
                  <span>{u.remarks}</span>
                  {u.consumed_material_name && u.consumed_qty > 0 && (
                    <span className="ms-2 badge bg-warning text-dark font-mono">
                      Material: -{u.consumed_qty} {u.consumed_unit || ''} {u.consumed_material_name}
                    </span>
                  )}
                  {u.photo_path && (
                    <a
                      href={u.photo_path}
                      target="_blank"
                      rel="noreferrer"
                      className="ms-2 badge bg-kpc-cobalt text-decoration-none"
                    >
                      <i className="bi bi-camera me-1"></i>Photo
                    </a>
                  )}
                </div>
                <span className="text-muted text-nowrap ms-2">{u.progress_percent}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
