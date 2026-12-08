import React from 'react';
import { KPC_BRAND } from '../constants';
import KPCLogo from './KPCLogo';

export default function Navbar({
  user,
  activeView,
  setActiveView,
  wsConnected,
  notifications,
  onMarkAllRead,
  onOpenAuth,
  onLogout,
  customLogoUrl,
}) {
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-kpc-slate sticky-top shadow-sm border-bottom border-secondary border-opacity-25 no-print">
      <div className="container-fluid px-3 px-lg-4">
        <button
          className="navbar-brand btn btn-link text-decoration-none d-flex align-items-center gap-2 p-0"
          onClick={() => setActiveView('visitor')}
        >
          <KPCLogo size={42} customLogoUrl={customLogoUrl} />
          <div className="text-start lh-sm">
            <div className="fw-bold text-white fs-6">{KPC_BRAND.name}</div>
            <div className="font-mono" style={{ fontSize: '0.68rem', color: '#93C5FD' }}>
              {KPC_BRAND.tagline}
            </div>
          </div>
        </button>

        <button
          className="navbar-toggler"
          type="button"
          data-bs-toggle="collapse"
          data-bs-target="#kpcNavbar"
        >
          <span className="navbar-toggler-icon"></span>
        </button>

        <div className="collapse navbar-collapse" id="kpcNavbar">
          <ul className="navbar-nav me-auto ms-lg-4 gap-1">
            <li className="nav-item">
              <button
                className={`nav-link btn btn-link ${activeView === 'visitor' ? 'active fw-bold text-white' : 'text-white-50'}`}
                onClick={() => setActiveView('visitor')}
              >
                <i className="bi bi-shop me-1"></i> Catalogue &amp; Public Site
              </button>
            </li>
            {user && (
              <li className="nav-item">
                <button
                  className={`nav-link btn btn-link ${activeView === 'portal' ? 'active fw-bold text-white' : 'text-white-50'}`}
                  onClick={() => setActiveView('portal')}
                >
                  <i className="bi bi-speedometer2 me-1"></i> {user.role_name} Portal
                </button>
              </li>
            )}
          </ul>

          <div className="d-flex flex-wrap align-items-center gap-2 mt-2 mt-lg-0">
            <span
              className="badge rounded-pill bg-dark bg-opacity-50 border border-secondary px-2 py-2 d-flex align-items-center gap-2"
              title="Real-time WebSocket + BroadcastChannel Cross-Tab Sync"
            >
              <span
                className="live-dot"
                style={{ background: wsConnected ? '#22c55e' : '#f59e0b' }}
              ></span>
              <span style={{ fontSize: '0.72rem' }}>
                {wsConnected ? 'Live Sync: Bus + Poll' : 'Sync Connecting...'}
              </span>
            </span>

            {user ? (
              <>
                <div className="dropdown">
                  <button
                    className="btn btn-sm btn-outline-light position-relative dropdown-toggle"
                    data-bs-toggle="dropdown"
                    aria-expanded="false"
                  >
                    <i className="bi bi-bell-fill"></i>
                    {unreadCount > 0 && (
                      <span className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-kpc-amber font-mono">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                  <div
                    className="dropdown-menu dropdown-menu-end p-2 shadow"
                    style={{ width: '320px', maxHeight: '360px', overflowY: 'auto' }}
                  >
                    <div className="d-flex justify-content-between align-items-center px-2 pb-2 border-bottom">
                      <strong className="small text-kpc-navy">Live Alerts</strong>
                      <button className="btn btn-link btn-sm p-0 text-decoration-none" onClick={onMarkAllRead}>
                        Mark all read
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <div className="text-muted small p-3 text-center">No notifications yet.</div>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`p-2 border-bottom small ${n.is_read ? 'bg-white' : 'bg-light fw-semibold'}`}
                        >
                          <div className="text-kpc-navy">{n.title}</div>
                          <div className="text-muted" style={{ fontSize: '0.76rem' }}>
                            {n.message}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="d-flex align-items-center gap-2 bg-white bg-opacity-10 rounded px-2 py-1 text-white">
                  <span className="badge bg-kpc-cobalt font-mono">{user.role_name}</span>
                  <span className="small fw-semibold d-none d-md-inline">{user.full_name}</span>
                </div>

                <button className="btn btn-sm btn-outline-light" onClick={onOpenAuth}>
                  Switch Tab Role
                </button>
                <button className="btn btn-sm btn-kpc-amber" onClick={onLogout}>
                  <i className="bi bi-box-arrow-right me-1"></i>Logout
                </button>
              </>
            ) : (
              <button className="btn btn-sm btn-kpc-amber fw-semibold px-3" onClick={onOpenAuth}>
                <i className="bi bi-person-lock me-1"></i>Portal Login / Register
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
