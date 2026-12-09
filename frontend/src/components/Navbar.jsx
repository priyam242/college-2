import React, { useState } from 'react';
import { KPC_BRAND } from '../constants';
import KPCLogo from './KPCLogo';

export default function Navbar({
  user,
  activeView,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onNavigateHome,
  onNavigateAllProducts,
  onNavigateCustomRFQ,
  onNavigateGallery,
  onNavigatePortalTab,
  cartCount = 0,
  onOpenCart,
  notifications = [],
  onMarkAllRead,
  onOpenAuth,
  onLogout,
  customLogoUrl,
}) {
  const [localSearch, setLocalSearch] = useState(searchQuery || '');
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const firstName = user?.full_name ? user.full_name.trim().split(/\s+/)[0] : 'Partner';

  const handleFormSubmit = (e) => {
    e.preventDefault();
    onSearchChange?.(localSearch);
    onSearchSubmit?.(localSearch);
  };

  const ordersTabKey =
    user?.role_name === 'EMPLOYEE' ? 'jobs' : 'orders';
  const dashboardTabKey =
    user?.role_name === 'ADMIN' ? 'dashboard' : user?.role_name === 'EMPLOYEE' ? 'jobs' : 'orders';
  const profileTabKey =
    user?.role_name === 'ADMIN' ? 'users' : 'profile';

  const roleFriendlyLabel =
    user?.role_name === 'ADMIN'
      ? 'Administrator'
      : user?.role_name === 'EMPLOYEE'
      ? 'Workshop Engineer'
      : 'Customer Account';

  return (
    <nav className="navbar navbar-expand-xl navbar-dark bg-kpc-slate sticky-top shadow-sm border-bottom border-secondary border-opacity-25 no-print">
      <div className="container-fluid px-3 px-xl-4 gap-2">
        {/* Left: KPC Brand Logo -> Always navigates Home */}
        <button
          type="button"
          className="navbar-brand btn btn-link text-decoration-none d-flex align-items-center gap-2 p-0 me-2"
          onClick={onNavigateHome}
        >
          <KPCLogo size={40} customLogoUrl={customLogoUrl} />
          <div className="text-start lh-sm">
            <div className="fw-bold text-white fs-6">{KPC_BRAND.name}</div>
            <div className="d-none d-sm-block font-mono" style={{ fontSize: '0.66rem', color: '#93C5FD' }}>
              Industrial Pattern &amp; CNC Store
            </div>
          </div>
        </button>

        {/* Mobile quick Cart + Toggler */}
        <div className="d-flex align-items-center gap-2 d-xl-none ms-auto">
          <button
            type="button"
            className="btn btn-sm btn-outline-light position-relative"
            onClick={onOpenCart}
            aria-label="Open Cart"
          >
            <i className="bi bi-cart3"></i>
            {cartCount > 0 && (
              <span className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-kpc-amber font-mono">
                {cartCount}
              </span>
            )}
          </button>
          <button
            className="navbar-toggler"
            type="button"
            data-bs-toggle="collapse"
            data-bs-target="#kpcNavbar"
            aria-label="Toggle navigation"
          >
            <span className="navbar-toggler-icon"></span>
          </button>
        </div>

        <div className="collapse navbar-collapse" id="kpcNavbar">
          {/* Center: Global Search + Clean Store Links */}
          <form
            onSubmit={handleFormSubmit}
            className="d-flex flex-grow-1 mx-xl-3 my-2 my-xl-0"
            style={{ maxWidth: '420px' }}
          >
            <div className="input-group input-group-sm">
              <input
                type="search"
                className="form-control bg-white text-dark border-0"
                placeholder="Search patterns, core boxes, CNC dies..."
                value={localSearch}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  onSearchChange?.(e.target.value);
                }}
              />
              <button className="btn btn-kpc-amber px-3" type="submit" aria-label="Search Products">
                <i className="bi bi-search"></i>
              </button>
            </div>
          </form>

          <ul className="navbar-nav me-auto align-items-xl-center gap-xl-1">
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link btn btn-link text-nowrap ${activeView === 'home' ? 'active fw-bold text-white' : 'text-white-75'}`}
                onClick={onNavigateHome}
              >
                Home
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link btn btn-link text-nowrap ${activeView === 'all_products' || activeView === 'product' ? 'active fw-bold text-white' : 'text-white-75'}`}
                onClick={onNavigateAllProducts}
              >
                All Products
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className="nav-link btn btn-link text-nowrap text-white-75"
                onClick={onNavigateCustomRFQ}
              >
                Custom CAD Order (RFQ)
              </button>
            </li>
            <li className="nav-item">
              <button
                type="button"
                className={`nav-link btn btn-link text-nowrap ${activeView === 'gallery' ? 'active fw-bold text-white' : 'text-white-75'}`}
                onClick={onNavigateGallery}
              >
                Work Gallery
              </button>
            </li>
          </ul>

          {/* Right: Cart Badge + Auth / Profile Dropdown */}
          <div className="d-flex flex-wrap align-items-center gap-2 mt-2 mt-xl-0">
            <button
              type="button"
              className="btn btn-sm btn-outline-light position-relative d-none d-xl-inline-flex align-items-center gap-2 px-3"
              onClick={onOpenCart}
              title="View Shopping Cart"
            >
              <i className="bi bi-cart3"></i>
              <span>Cart</span>
              {cartCount > 0 && (
                <span className="badge rounded-pill bg-kpc-amber text-white font-mono">
                  {cartCount}
                </span>
              )}
            </button>

            {user ? (
              <>
                <div className="dropdown">
                  <button
                    className="btn btn-sm btn-outline-light position-relative"
                    data-bs-toggle="dropdown"
                    aria-expanded="false"
                    aria-label="Notifications"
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
                      <strong className="small text-kpc-slate">Notifications</strong>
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
                          <div className="text-kpc-slate">{n.title}</div>
                          <div className="text-muted" style={{ fontSize: '0.76rem' }}>
                            {n.message}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="dropdown">
                  <button
                    className="btn btn-sm btn-kpc-amber fw-semibold dropdown-toggle px-3"
                    type="button"
                    data-bs-toggle="dropdown"
                    aria-expanded="false"
                  >
                    Hi, {firstName}
                  </button>
                  <ul className="dropdown-menu dropdown-menu-end shadow-lg" style={{ minWidth: '220px' }}>
                    <li className="px-3 py-2 border-bottom">
                      <div className="fw-bold small text-kpc-slate">{user.full_name}</div>
                      <div className="text-muted" style={{ fontSize: '0.75rem' }}>{roleFriendlyLabel}</div>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item small py-2"
                        onClick={() => onNavigatePortalTab(ordersTabKey)}
                      >
                        <i className="bi bi-bag-check me-2 text-kpc-cobalt"></i>
                        {user.role_name === 'EMPLOYEE' ? 'My Assigned Jobs' : 'My Orders'}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item small py-2"
                        onClick={() => onNavigatePortalTab(dashboardTabKey)}
                      >
                        <i className="bi bi-speedometer2 me-2 text-kpc-cobalt"></i>My Dashboard
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item small py-2"
                        onClick={() => onNavigatePortalTab(profileTabKey)}
                      >
                        <i className="bi bi-person-gear me-2 text-kpc-cobalt"></i>Profile &amp; Password
                      </button>
                    </li>
                    <li><hr className="dropdown-divider my-1" /></li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item small py-2 text-danger fw-semibold"
                        onClick={onLogout}
                      >
                        <i className="bi bi-box-arrow-right me-2"></i>Sign Out
                      </button>
                    </li>
                  </ul>
                </div>
              </>
            ) : (
              <button type="button" className="btn btn-sm btn-kpc-amber fw-semibold px-3" onClick={() => onOpenAuth('CUSTOMER')}>
                <i className="bi bi-person-circle me-1"></i>Login / Register
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
