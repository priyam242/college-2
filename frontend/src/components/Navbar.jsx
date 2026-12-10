import React, { useEffect, useRef, useState } from 'react';
import KPCLogo from './KPCLogo';
import NotificationBellDrawer from './NotificationBellDrawer';
import { cleanUserDisplayName } from './Sidebar';

export default function Navbar({
  user,
  companyInfo = null,
  customLogoUrl = null,
  viewMode,
  notifications = [],
  onLogoGoHome,
  onToggleSidebar,
  onGoPublicHome,
  onGoDashboard,
  onOpenPortalTab,
  onOpenAuth,
  onLogout,
  onMarkOneNotifRead,
  onMarkNotifsRead,
  onClearNotifs,
  onJumpToNotification,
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
            <KPCLogo size={36} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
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
                    setNotifOpen((v) => !v);
                    setUserMenuOpen(false);
                  }}
                  aria-label="Automated Messages & Alerts"
                  data-testid="navbar-bell-btn"
                >
                  <i className="bi bi-bell"></i>
                  {unreadCount > 0 && (
                    <span
                      className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger text-white font-mono"
                      style={{ fontSize: '0.62rem' }}
                      data-testid="navbar-bell-badge"
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>
              </div>

              <NotificationBellDrawer
                open={notifOpen}
                onClose={() => setNotifOpen(false)}
                notifications={notifications}
                onMarkOneRead={onMarkOneNotifRead}
                onMarkAllRead={onMarkNotifsRead}
                onClearAll={onClearNotifs}
                onJumpToNotification={onJumpToNotification}
              />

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
