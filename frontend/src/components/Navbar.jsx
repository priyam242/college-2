import React, { useEffect, useRef, useState } from 'react';
import { KPC_BRAND } from '../constants';
import KPCLogo from './KPCLogo';

export default function Navbar({
  user,
  viewMode,
  onNavigateView,
  onNavigatePortalTab,
  searchTerm = '',
  onSearchChange,
  onSearchSubmit,
  activeInquiryCount = 0,
  onOpenAuth,
  onLogout,
  logoUrl,
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const roleName = user?.role_name || null;
  const firstName = user?.full_name ? user.full_name.split(' ')[0] : 'Account';
  const isAdmin = roleName === 'ADMIN';
  const isEmployee = roleName === 'EMPLOYEE';
  const isCustomer = roleName === 'CUSTOMER';

  const handleFormSubmit = (e) => {
    e.preventDefault();
    onSearchSubmit?.(searchTerm);
    setMobileNavOpen(false);
  };

  const navBrandAction = () => {
    setMobileNavOpen(false);
    if (isAdmin || isEmployee) {
      onNavigateView?.('portal');
    } else {
      onNavigateView?.('home');
    }
  };

  return (
    <nav className="navbar navbar-expand-lg kpc-navbar sticky-top border-bottom">
      <div className="container-fluid px-3 px-lg-4 gap-2">
        {/* Brand Identity */}
        <button
          type="button"
          className="navbar-brand btn btn-link text-decoration-none d-flex align-items-center gap-2 p-0 m-0 text-start"
          onClick={navBrandAction}
        >
          <KPCLogo size={38} customLogoUrl={logoUrl} />
          <div>
            <div className="fw-bold text-white lh-1" style={{ fontSize: '1.02rem' }}>
              {KPC_BRAND.name}
            </div>
            <small className="font-mono d-none d-sm-block" style={{ fontSize: '0.68rem', color: '#CBD5E1' }}>
              {isAdmin && viewMode === 'portal'
                ? 'Administration & Operations Portal'
                : isEmployee
                  ? 'Odhav GIDC • Workshop & Shop-Floor'
                  : 'Odhav GIDC • Wooden & CNC Patterns'}
            </small>
          </div>
        </button>

        {/* Mobile Toggler */}
        <button
          className="navbar-toggler border-secondary text-white py-1 px-2"
          type="button"
          onClick={() => setMobileNavOpen((v) => !v)}
          aria-label="Toggle Navigation"
        >
          <i className="bi bi-list fs-4"></i>
        </button>

        {/* Role-Aware Collapsible Body */}
        <div className={`collapse navbar-collapse ${mobileNavOpen ? 'show mt-2 mt-lg-0' : ''}`}>
          {/* ADMIN NAVBAR */}
          {isAdmin && (
            <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between w-100 gap-2 ms-lg-3">
              {viewMode !== 'portal' ? (
                <>
                  <form
                    onSubmit={handleFormSubmit}
                    className="d-flex flex-grow-1 mx-lg-2 my-2 my-lg-0"
                    style={{ maxWidth: '390px' }}
                  >
                    <div className="input-group input-group-sm">
                      <input
                        type="search"
                        className="form-control bg-white border-0"
                        placeholder="Search valve patterns, pump casings, match plates..."
                        value={searchTerm}
                        onChange={(e) => onSearchChange?.(e.target.value)}
                        aria-label="Search patterns"
                      />
                      <button className="btn btn-kpc-amber fw-semibold px-3" type="submit" aria-label="Search">
                        <i className="bi bi-search"></i>
                      </button>
                    </div>
                  </form>

                  <ul className="navbar-nav align-items-lg-center gap-1 me-lg-auto">
                    <li className="nav-item">
                      <button
                        type="button"
                        className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'home' ? 'fw-semibold' : ''}`}
                        onClick={() => {
                          onNavigateView?.('home');
                          setMobileNavOpen(false);
                        }}
                      >
                        Home
                      </button>
                    </li>
                    <li className="nav-item">
                      <button
                        type="button"
                        className={`nav-link btn btn-link btn-sm px-2 ${
                          viewMode === 'all_products' || viewMode === 'product' ? 'fw-semibold' : ''
                        }`}
                        onClick={() => {
                          onNavigateView?.('all_products');
                          setMobileNavOpen(false);
                        }}
                      >
                        Pattern Catalogue
                      </button>
                    </li>
                    <li className="nav-item">
                      <button
                        type="button"
                        className="nav-link btn btn-link btn-sm px-2"
                        onClick={() => {
                          onNavigateView?.('portal');
                          onNavigatePortalTab?.('rfqs');
                          setMobileNavOpen(false);
                        }}
                      >
                        Upload Custom Drawing
                      </button>
                    </li>
                    <li className="nav-item">
                      <button
                        type="button"
                        className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'gallery' ? 'fw-semibold' : ''}`}
                        onClick={() => {
                          onNavigateView?.('gallery');
                          setMobileNavOpen(false);
                        }}
                      >
                        Work Gallery
                      </button>
                    </li>
                  </ul>
                </>
              ) : (
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-amber fw-semibold"
                    onClick={() => {
                      onNavigateView?.('portal');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-speedometer2 me-1"></i>Admin Operations Portal
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light"
                    onClick={() => {
                      onNavigateView?.('home');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-globe me-1"></i>Public Website Preview
                  </button>
                </div>
              )}

              <div className="d-flex align-items-center gap-2 ms-lg-auto" ref={dropdownRef}>
                {viewMode !== 'portal' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-amber fw-semibold"
                    onClick={() => {
                      onNavigateView?.('portal');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-gear-fill me-1"></i>⚙ Admin Portal
                  </button>
                )}
                <div className="position-relative">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light d-flex align-items-center gap-2 px-3"
                    onClick={() => setDropdownOpen((v) => !v)}
                  >
                    <i className="bi bi-shield-check text-kpc-amber"></i>
                    <span className="fw-semibold text-white">{user.full_name || 'Kaushik Mistry (Proprietor)'}</span>
                    <i className={`bi bi-chevron-${dropdownOpen ? 'up' : 'down'}`} style={{ fontSize: '0.7rem' }}></i>
                  </button>
                  {dropdownOpen && (
                    <div
                      className="dropdown-menu dropdown-menu-end show shadow-lg border-0 mt-2 py-2"
                      style={{ minWidth: '235px', right: 0 }}
                    >
                      <div className="px-3 py-1 border-bottom mb-1">
                        <div className="fw-bold small text-kpc-slate">{user.full_name}</div>
                        <div className="text-muted font-mono" style={{ fontSize: '0.7rem' }}>{user.email}</div>
                      </div>
                      <button
                        className="dropdown-item small py-2"
                        onClick={() => {
                          setDropdownOpen(false);
                          onNavigateView?.('portal');
                          onNavigatePortalTab?.('rfqs');
                        }}
                      >
                        <i className="bi bi-grid-1x2 me-2 text-kpc-cobalt"></i>Admin Dashboard
                      </button>
                      <button
                        className="dropdown-item small py-2"
                        onClick={() => {
                          setDropdownOpen(false);
                          onNavigateView?.('portal');
                          onNavigatePortalTab?.('profile');
                        }}
                      >
                        <i className="bi bi-key me-2 text-secondary"></i>Profile &amp; Password
                      </button>
                      <div className="dropdown-divider my-1"></div>
                      <button
                        className="dropdown-item small py-2 text-danger fw-semibold"
                        onClick={() => {
                          setDropdownOpen(false);
                          onLogout?.();
                        }}
                      >
                        <i className="bi bi-box-arrow-right me-2"></i>Sign Out
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* EMPLOYEE NAVBAR */}
          {isEmployee && (
            <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between w-100 gap-2 ms-lg-3">
              <ul className="navbar-nav align-items-lg-center gap-1">
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'portal' ? 'text-white fw-semibold' : 'text-white-50'}`}
                    onClick={() => {
                      onNavigateView?.('portal');
                      onNavigatePortalTab?.('jobs');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-tools me-1"></i>Assigned Shop-Floor Jobs
                  </button>
                </li>
                <li className="nav-item">
                  <button
                    type="button"
                    className="nav-link btn btn-link btn-sm px-2 text-white-50"
                    onClick={() => {
                      onNavigateView?.('portal');
                      onNavigatePortalTab?.('profile');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-key me-1"></i>Profile &amp; Password
                  </button>
                </li>
              </ul>

              <div className="d-flex align-items-center gap-2 ms-lg-auto" ref={dropdownRef}>
                <span className="small text-white-50 d-none d-md-inline">
                  <i className="bi bi-person-badge me-1 text-kpc-amber"></i>{user.full_name}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onLogout?.();
                  }}
                >
                  <i className="bi bi-box-arrow-right me-1"></i>Logout
                </button>
              </div>
            </div>
          )}

          {/* VISITOR OR CUSTOMER NAVBAR */}
          {!isAdmin && !isEmployee && (
            <>
              <form
                onSubmit={handleFormSubmit}
                className="d-flex flex-grow-1 mx-lg-3 my-2 my-lg-0"
                style={{ maxWidth: '470px' }}
              >
                <div className="input-group input-group-sm">
                  <input
                    type="search"
                    className="form-control bg-white border-0"
                    placeholder="Search valve patterns, pump casings, match plates, core boxes..."
                    value={searchTerm}
                    onChange={(e) => onSearchChange?.(e.target.value)}
                    aria-label="Search patterns"
                  />
                  <button className="btn btn-kpc-amber fw-semibold px-3" type="submit" aria-label="Search">
                    <i className="bi bi-search"></i>
                  </button>
                </div>
              </form>

              <ul className="navbar-nav align-items-lg-center gap-1 me-lg-auto">
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'home' ? 'text-white fw-semibold' : 'text-white-50'}`}
                    onClick={() => {
                      onNavigateView?.('home');
                      setMobileNavOpen(false);
                    }}
                  >
                    Home
                  </button>
                </li>
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link btn-sm px-2 ${
                      viewMode === 'all_products' || viewMode === 'product' ? 'text-white fw-semibold' : 'text-white-50'
                    }`}
                    onClick={() => {
                      onNavigateView?.('all_products');
                      setMobileNavOpen(false);
                    }}
                  >
                    Pattern Catalogue
                  </button>
                </li>
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'custom_rfq' ? 'text-white fw-semibold' : 'text-white-50'}`}
                    onClick={() => {
                      if (isCustomer) {
                        onNavigateView?.('portal');
                        onNavigatePortalTab?.('rfq');
                      } else {
                        onNavigateView?.('custom_rfq');
                      }
                      setMobileNavOpen(false);
                    }}
                  >
                    Upload Custom Drawing
                  </button>
                </li>
                <li className="nav-item">
                  <button
                    type="button"
                    className={`nav-link btn btn-link btn-sm px-2 ${viewMode === 'gallery' ? 'text-white fw-semibold' : 'text-white-50'}`}
                    onClick={() => {
                      onNavigateView?.('gallery');
                      setMobileNavOpen(false);
                    }}
                  >
                    Work Gallery
                  </button>
                </li>
              </ul>

              <div className="d-flex align-items-center gap-2 mt-2 mt-lg-0" ref={dropdownRef}>
                {isCustomer && (
                  <button
                    type="button"
                    className={`btn btn-sm d-flex align-items-center gap-2 ${
                      viewMode === 'portal' ? 'btn-kpc-amber fw-semibold' : 'btn-outline-light'
                    }`}
                    onClick={() => {
                      onNavigateView?.('portal');
                      onNavigatePortalTab?.('orders');
                      setMobileNavOpen(false);
                    }}
                  >
                    <i className="bi bi-clipboard2-check"></i>
                    <span>My Inquiries &amp; Orders</span>
                    {activeInquiryCount > 0 && (
                      <span className="badge rounded-pill bg-kpc-cobalt font-mono">{activeInquiryCount}</span>
                    )}
                  </button>
                )}

                {!user ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-kpc-amber fw-semibold px-3"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onOpenAuth?.('login', 'CUSTOMER');
                    }}
                  >
                    <i className="bi bi-person-circle me-1"></i>Login / Register
                  </button>
                ) : (
                  <div className="position-relative">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light d-flex align-items-center gap-2 px-3"
                      onClick={() => setDropdownOpen((v) => !v)}
                    >
                      <i className="bi bi-person-circle text-kpc-amber"></i>
                      <span className="fw-semibold">Hi, {firstName}</span>
                      <i className={`bi bi-chevron-${dropdownOpen ? 'up' : 'down'}`} style={{ fontSize: '0.7rem' }}></i>
                    </button>
                    {dropdownOpen && (
                      <div
                        className="dropdown-menu dropdown-menu-end show shadow-lg border-0 mt-2 py-2"
                        style={{ minWidth: '230px', right: 0 }}
                      >
                        <div className="px-3 py-1 border-bottom mb-1">
                          <div className="fw-bold small text-kpc-slate">{user.full_name}</div>
                          <div className="text-muted font-mono" style={{ fontSize: '0.7rem' }}>{user.email}</div>
                        </div>
                        <button
                          className="dropdown-item small py-2"
                          onClick={() => {
                            setDropdownOpen(false);
                            onNavigateView?.('portal');
                            onNavigatePortalTab?.('orders');
                          }}
                        >
                          <i className="bi bi-box-seam me-2 text-kpc-cobalt"></i>My Inquiries &amp; Orders
                        </button>
                        <button
                          className="dropdown-item small py-2"
                          onClick={() => {
                            setDropdownOpen(false);
                            onNavigateView?.('portal');
                            onNavigatePortalTab?.('quotes');
                          }}
                        >
                          <i className="bi bi-file-earmark-text me-2 text-kpc-amber"></i>Quotations &amp; Revisions
                        </button>
                        <button
                          className="dropdown-item small py-2"
                          onClick={() => {
                            setDropdownOpen(false);
                            onNavigateView?.('portal');
                            onNavigatePortalTab?.('invoices');
                          }}
                        >
                          <i className="bi bi-receipt me-2 text-success"></i>GST Invoices &amp; Payments
                        </button>
                        <button
                          className="dropdown-item small py-2"
                          onClick={() => {
                            setDropdownOpen(false);
                            onNavigateView?.('portal');
                            onNavigatePortalTab?.('profile');
                          }}
                        >
                          <i className="bi bi-key me-2 text-secondary"></i>Profile &amp; Password
                        </button>
                        <div className="dropdown-divider my-1"></div>
                        <button
                          className="dropdown-item small py-2 text-danger fw-semibold"
                          onClick={() => {
                            setDropdownOpen(false);
                            onLogout?.();
                          }}
                        >
                          <i className="bi bi-box-arrow-right me-2"></i>Sign Out
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
