import React, { useEffect, useRef, useState } from 'react';
import KPCLogo from './KPCLogo';
import { cleanUserDisplayName } from './Sidebar';

export default function Navbar({
  user,
  companyInfo = null,
  viewMode,
  notifications = [],
  onLogoGoHome,
  onToggleSidebar,
  onGoPublicHome,
  onGoDashboard,
  onOpenPortalTab,
  onOpenAuth,
  onLogout,
  onMarkNotifsRead,
  searchTerm = '',
  onSearchChange,
  onSearchSubmit,
}) {
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const navRightRef = useRef(null);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const shortName = cleanUserDisplayName(user?.full_name);
  const isPortal = Boolean(user && viewMode === 'portal');

  useEffect(() => {
    const handleOutside = (e) => {
      if (navRightRef.current && !navRightRef.current.contains(e.target)) {
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSearchFormSubmit = (e) => {
    e.preventDefault();
    onSearchSubmit?.(searchTerm);
  };

  return (
    <header className="kpc-navbar">
      <div className="container-fluid px-3 px-lg-4 h-100 d-flex align-items-center justify-content-between flex-nowrap gap-2 gap-md-3">
        {/* Left: Sidebar Toggle + Clickable Brand Logo -> ALWAYS Home */}
        <div className="d-flex align-items-center gap-2 gap-sm-3 flex-shrink-0">
          <button
            type="button"
            className="btn kpc-nav-hamburger"
            onClick={() => onToggleSidebar?.()}
            aria-label="Toggle Navigation Sidebar"
            title="Toggle Navigation Sidebar"
          >
            <i className="bi bi-list fs-5"></i>
          </button>

          <button
            type="button"
            className="btn btn-link p-0 border-0 text-decoration-none d-flex align-items-center gap-2 text-start flex-shrink-0 kpc-brand-home-btn"
            onClick={() => {
              setUserMenuOpen(false);
              setNotifOpen(false);
              onLogoGoHome?.();
            }}
            aria-label="Khodel Pattern Craft Home"
            title="Go to Home Page"
          >
            <KPCLogo size={36} />
            <div className="lh-sm">
              <div
                className="fw-bold text-white text-nowrap"
                style={{ fontSize: '0.98rem', letterSpacing: '-0.01em' }}
              >
                {companyInfo?.name || 'Khodel Pattern Craft'}
              </div>
              <div
                className="font-mono text-white-50 d-none d-lg-block text-nowrap"
                style={{ fontSize: '0.67rem' }}
              >
                {companyInfo?.tagline || 'Precision Foundry Patterns · CNC & Wood'}
              </div>
            </div>
          </button>
        </div>

        {/* Center: Clean Search Bar on Public / Catalogue views only */}
        {!isPortal && viewMode !== 'admin_login' && (
          <form
            className="d-none d-md-flex flex-grow-1 mx-2 mx-lg-4"
            style={{ maxWidth: '460px' }}
            onSubmit={handleSearchFormSubmit}
          >
            <div className="input-group input-group-sm kpc-nav-search-group">
              <input
                type="search"
                className="form-control bg-white text-dark border-0"
                placeholder="Search valve patterns, pump casings, match plates, core boxes..."
                value={searchTerm}
                onChange={(e) => onSearchChange?.(e.target.value)}
                aria-label="Search patterns"
              />
              <button className="btn btn-kpc-amber px-3" type="submit" aria-label="Search">
                <i className="bi bi-search"></i>
              </button>
            </div>
          </form>
        )}

        {/* Right: Single Role-Aware Action + Notification Bell + Clean User Dropdown */}
        <div
          ref={navRightRef}
          className="d-flex align-items-center gap-2 flex-shrink-0 ms-auto flex-nowrap"
        >
          {user ? (
            <>
              {isPortal ? (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light text-nowrap d-none d-sm-inline-flex align-items-center"
                  onClick={() => onGoPublicHome?.()}
                >
                  <i className="bi bi-globe2 me-1"></i>Live Website
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-kpc-amber fw-semibold text-nowrap d-inline-flex align-items-center"
                  onClick={() => onGoDashboard?.()}
                >
                  Go to Dashboard <i className="bi bi-arrow-right ms-1"></i>
                </button>
              )}

              {/* Notification Bell */}
              <div className="position-relative">
                <button
                  type="button"
                  className="btn btn-sm kpc-nav-icon-btn position-relative"
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    setUserMenuOpen(false);
                    if (next && unreadCount > 0) onMarkNotifsRead?.();
                  }}
                  aria-label="Notifications"
                >
                  <i className="bi bi-bell"></i>
                  {unreadCount > 0 && (
                    <span
                      className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-kpc-amber text-dark font-mono"
                      style={{ fontSize: '0.62rem' }}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="kpc-nav-dropdown kpc-nav-dropdown-wide">
                    <div className="d-flex justify-content-between align-items-center px-3 py-2 border-bottom">
                      <strong className="small text-kpc-slate">Alerts &amp; Updates</strong>
                      <span className="badge bg-light text-dark border font-mono">{notifications.length}</span>
                    </div>
                    <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
                      {notifications.length === 0 ? (
                        <div className="p-3 text-muted small text-center">No recent alerts.</div>
                      ) : (
                        notifications.slice(0, 8).map((n) => (
                          <div key={n.id} className="px-3 py-2 border-bottom small">
                            <div className="fw-semibold text-kpc-slate">{n.title}</div>
                            <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                              {n.message}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Account Dropdown */}
              <div className="position-relative">
                <button
                  type="button"
                  className="btn btn-sm kpc-nav-user-btn text-nowrap d-inline-flex align-items-center gap-2"
                  onClick={() => {
                    setUserMenuOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                >
                  <i className="bi bi-person-circle text-kpc-amber"></i>
                  <span className="fw-semibold">{shortName}</span>
                  <i className="bi bi-chevron-down" style={{ fontSize: '0.7rem' }}></i>
                </button>

                {userMenuOpen && (
                  <div className="kpc-nav-dropdown">
                    <div className="px-3 py-2 border-bottom bg-light">
                      <div className="fw-bold text-kpc-slate small text-truncate">{shortName}</div>
                      <div className="font-mono text-muted" style={{ fontSize: '0.7rem' }}>
                        {user.role_name} · {user.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="kpc-nav-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onGoDashboard?.();
                      }}
                    >
                      <i className="bi bi-speedometer2 me-2 text-kpc-cobalt"></i>My Dashboard
                    </button>
                    <button
                      type="button"
                      className="kpc-nav-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onOpenPortalTab?.(user.role_name === 'ADMIN' ? 'audit' : 'profile');
                      }}
                    >
                      <i className="bi bi-shield-lock me-2 text-kpc-slate"></i>Profile &amp; Password
                    </button>
                    <button
                      type="button"
                      className="kpc-nav-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onGoPublicHome?.();
                      }}
                    >
                      <i className="bi bi-house-door me-2 text-kpc-amber"></i>Public Website
                    </button>
                    <div className="border-top my-1"></div>
                    <button
                      type="button"
                      className="kpc-nav-dropdown-item text-danger"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onLogout?.();
                      }}
                    >
                      <i className="bi bi-box-arrow-right me-2"></i>Sign Out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-kpc-amber fw-semibold text-nowrap px-3"
              onClick={() => onOpenAuth?.('CUSTOMER')}
            >
              <i className="bi bi-person-check me-1"></i>Login / Register
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
