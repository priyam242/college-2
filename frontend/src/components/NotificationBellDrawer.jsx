import React from 'react';

const EVENT_STYLE_MAP = {
  WELCOME_CUSTOMER: { icon: 'bi-person-heart', badgeClass: 'bg-primary', label: 'WELCOME' },
  RFQ_SUBMITTED: { icon: 'bi-file-earmark-plus', badgeClass: 'bg-kpc-cobalt', label: 'RFQ INQUIRY' },
  RFQ_REPEATED: { icon: 'bi-arrow-repeat', badgeClass: 'bg-kpc-cobalt', label: 'REPEAT RFQ' },
  QUOTATION_SENT: { icon: 'bi-file-earmark-text', badgeClass: 'bg-warning text-dark', label: 'QUOTATION' },
  QUOTATION_REVISED: { icon: 'bi-pencil-square', badgeClass: 'bg-warning text-dark', label: 'REVISED QUOTE' },
  ORDER_CONFIRMED: { icon: 'bi-check2-circle', badgeClass: 'bg-success', label: 'ORDER CONFIRMED' },
  ADMIN_DIRECT_ORDER_CREATED: { icon: 'bi-check2-circle', badgeClass: 'bg-success', label: 'DIRECT ORDER' },
  JOB_ASSIGNED: { icon: 'bi-hammer', badgeClass: 'bg-kpc-slate', label: 'JOB ASSIGNED' },
  JOB_REOPENED: { icon: 'bi-arrow-counterclockwise', badgeClass: 'bg-warning text-dark', label: 'JOB REOPENED' },
  WORK_STARTED: { icon: 'bi-play-circle-fill', badgeClass: 'bg-info text-dark', label: 'WORK STARTED' },
  WORK_COMPLETED: { icon: 'bi-patch-check-fill', badgeClass: 'bg-success', label: 'WORK COMPLETED' },
  LOW_STOCK_ALERT: { icon: 'bi-exclamation-triangle-fill', badgeClass: 'bg-danger', label: 'LOW STOCK' },
  WARNING: { icon: 'bi-exclamation-triangle-fill', badgeClass: 'bg-danger', label: 'WARNING' },
  ORDER_DISPATCHED: { icon: 'bi-truck', badgeClass: 'bg-kpc-cobalt', label: 'DISPATCHED' },
  SUPPORT_REPLY: { icon: 'bi-chat-left-text-fill', badgeClass: 'bg-primary', label: 'SUPPORT REPLY' },
  SUPPORT_TICKET: { icon: 'bi-life-preserver', badgeClass: 'bg-warning text-dark', label: 'SUPPORT TICKET' },
  PRODUCTION_ISSUE_RESOLVED: { icon: 'bi-tools', badgeClass: 'bg-success', label: 'ISSUE RESOLVED' },
  SYSTEM_TEST: { icon: 'bi-broadcast', badgeClass: 'bg-success', label: 'DIRECT NOTICE' },
};

export default function NotificationBellDrawer({
  open = false,
  onClose,
  notifications = [],
  onMarkOneRead,
  onMarkAllRead,
  onClearAll,
  onJumpToNotification,
}) {
  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <>
      <div
        className="position-fixed top-0 start-0 w-100 h-100"
        style={{ backgroundColor: 'rgba(11, 19, 43, 0.45)', zIndex: 1090 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Automated Messages & Alerts"
        className="position-fixed top-0 end-0 h-100 bg-white shadow-lg d-flex flex-column border-start"
        style={{ width: '410px', maxWidth: '94vw', zIndex: 1095 }}
      >
        <div
          className="px-3 py-3 text-white d-flex justify-content-between align-items-center"
          style={{ backgroundColor: '#0B132B' }}
        >
          <div>
            <div className="d-flex align-items-center gap-2">
              <i className="bi bi-bell-fill text-kpc-amber"></i>
              <h6 className="mb-0 fw-bold">Automated Messages &amp; Alerts</h6>
              {unreadCount > 0 && (
                <span className="badge rounded-pill bg-danger font-mono">{unreadCount} unread</span>
              )}
            </div>
            <div className="text-white-50 font-mono" style={{ fontSize: '0.7rem' }}>
              Click any alert to open its exact screen
            </div>
          </div>
          <button
            type="button"
            className="btn-close btn-close-white"
            aria-label="Close Alerts Drawer"
            onClick={onClose}
          />
        </div>

        <div className="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center gap-2">
          <span className="small text-muted font-mono">
            {notifications.length} message{notifications.length === 1 ? '' : 's'}
          </span>
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-outline-kpc-cobalt py-0 px-2"
              disabled={unreadCount === 0}
              onClick={() => onMarkAllRead?.()}
            >
              <i className="bi bi-check2-all me-1"></i>Mark All Read
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger py-0 px-2"
              disabled={notifications.length === 0}
              onClick={() => onClearAll?.()}
            >
              <i className="bi bi-trash me-1"></i>Clear
            </button>
          </div>
        </div>

        <div className="flex-grow-1 overflow-auto p-2" style={{ backgroundColor: '#F8FAFC' }}>
          {notifications.length === 0 ? (
            <div className="text-center text-muted py-5 px-3">
              <i className="bi bi-inbox fs-2 d-block mb-2 opacity-50"></i>
              <div className="fw-semibold small text-kpc-slate">All caught up</div>
              <div className="small">Automated order, quote, workshop &amp; stock messages will appear here.</div>
            </div>
          ) : (
            <div className="d-grid gap-2">
              {notifications.map((n) => {
                const styleInfo = EVENT_STYLE_MAP[n.event_type] || {
                  icon: 'bi-bell',
                  badgeClass: 'bg-secondary',
                  label: n.event_type || 'UPDATE',
                };
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.is_read) onMarkOneRead?.(n.id);
                      onJumpToNotification?.(n);
                      onClose?.();
                    }}
                    className={`w-100 text-start border rounded-3 p-2 bg-white shadow-sm ${
                      !n.is_read ? 'border-primary border-2' : ''
                    }`}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="d-flex justify-content-between align-items-center gap-2 mb-1">
                      <span className={`badge font-mono ${styleInfo.badgeClass}`} style={{ fontSize: '0.65rem' }}>
                        <i className={`bi ${styleInfo.icon} me-1`}></i>
                        {styleInfo.label}
                      </span>
                      <div className="d-flex align-items-center gap-1">
                        {!n.is_read && (
                          <span
                            className="rounded-circle bg-danger d-inline-block"
                            style={{ width: '8px', height: '8px' }}
                            title="Unread"
                          />
                        )}
                        <span className="font-mono text-muted" style={{ fontSize: '0.68rem' }}>
                          {n.created_at ? new Date(n.created_at).toLocaleString('en-IN') : ''}
                        </span>
                      </div>
                    </div>
                    <div className="fw-bold text-kpc-slate small mb-1">{n.title}</div>
                    <div className="text-muted" style={{ fontSize: '0.78rem', lineHeight: '1.35' }}>
                      {n.message}
                    </div>
                    <div className="d-flex justify-content-between align-items-center mt-2 pt-1 border-top">
                      <span className="font-mono text-muted" style={{ fontSize: '0.65rem' }}>
                        <i className="bi bi-broadcast-pin me-1"></i>
                        {n.channel_status && n.channel_status !== 'IN_APP_DELIVERED' ? n.channel_status : 'In-App Alert'}
                      </span>
                      {n.link_tab && (
                        <span className="small fw-semibold text-kpc-cobalt" style={{ fontSize: '0.72rem' }}>
                          Open section <i className="bi bi-arrow-right-short"></i>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
