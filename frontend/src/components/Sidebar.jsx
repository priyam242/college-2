import React from 'react';
import KPCLogo from './KPCLogo';

export function cleanUserDisplayName(fullName) {
  if (!fullName) return 'User';
  return String(fullName)
    .replace(/\s*\(Proprietor\)\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function Sidebar({
  mode = 'portal', // 'portal' | 'drawer'
  role = 'CUSTOMER',
  user = null,
  companyInfo = null,
  customLogoUrl = null,
  activeKey = '',
  onSelect,
  groups = [],
  collapsed = false,
  mobileOpen = false,
  onCloseMobile,
  onGoPublicHome,
  onGoDashboard,
  onOpenAuth,
  onLogout,
  // Public drawer extras
  categories = [],
  activeCategory = 'ALL',
  onSelectPublicCategory,
  onNavigateSection,
  onOpenCustomRfq,
}) {
  const shortName = cleanUserDisplayName(user?.full_name);

  if (mode === 'drawer') {
    const quickCats = [
      { key: 'ALL', label: 'All Pattern Solutions', icon: 'bi-grid-3x3-gap' },
      ...categories.map((cat) => ({
        key: cat.name,
        label: cat.name,
        icon: 'bi-tag',
      })),
    ];

    const jumpTo = (target) => {
      onCloseMobile?.();
      onNavigateSection?.(target);
    };

    return (
      <>
        {mobileOpen && (
          <div
            className="kpc-sidebar-backdrop"
            onClick={() => onCloseMobile?.()}
            aria-hidden="true"
          />
        )}
        <aside
          className={`kpc-sidebar kpc-sidebar-drawer ${mobileOpen ? 'open' : ''}`}
          aria-label="Website Navigation Drawer"
        >
          <div className="kpc-sidebar-header d-flex justify-content-between align-items-center">
            <div className="d-flex align-items-center gap-2 overflow-hidden">
              <KPCLogo size={28} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
              <div className="overflow-hidden">
                <div className="fw-bold text-white small text-truncate">{companyInfo?.name || 'Khodel Pattern Craft'}</div>
                <div className="font-mono text-white-50" style={{ fontSize: '0.68rem' }}>
                  G.I.D.C. ODHAV &bull; AHMEDABAD
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-light border-0"
              onClick={() => onCloseMobile?.()}
              aria-label="Close Menu"
            >
              <i className="bi bi-x-lg"></i>
            </button>
          </div>

          <div className="kpc-sidebar-body">
            <div className="kpc-sidebar-group-label">EXPLORE WEBSITE</div>
            <button
              type="button"
              className={`kpc-sidebar-item ${activeCategory === 'ALL' ? 'active' : ''}`}
              onClick={() => {
                onCloseMobile?.();
                onGoPublicHome?.();
              }}
            >
              <i className="bi bi-house-door kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">Home</span>
            </button>

            <button
              type="button"
              className="kpc-sidebar-item"
              onClick={() => {
                onCloseMobile?.();
                onSelectPublicCategory?.('ALL');
              }}
            >
              <i className="bi bi-gear-wide-connected kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">All Pattern Solutions</span>
            </button>

            <div className="ps-3 d-flex flex-column gap-1 mb-2">
              {quickCats.slice(1, 5).map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  className={`kpc-sidebar-subitem ${activeCategory === cat.key ? 'active' : ''}`}
                  onClick={() => {
                    onCloseMobile?.();
                    onSelectPublicCategory?.(cat.key);
                  }}
                >
                  <i className="bi bi-chevron-right me-2" style={{ fontSize: '0.68rem' }}></i>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="kpc-sidebar-item"
              onClick={() => {
                onCloseMobile?.();
                onOpenCustomRfq?.();
              }}
            >
              <i className="bi bi-file-earmark-ruled kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">Upload Custom CAD Drawing</span>
            </button>

            <button
              type="button"
              className="kpc-sidebar-item"
              onClick={() => jumpTo('infrastructure')}
            >
              <i className="bi bi-building-gear kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">CNC &amp; Wood Shop Infrastructure</span>
            </button>

            <button
              type="button"
              className="kpc-sidebar-item"
              onClick={() => jumpTo('portfolio')}
            >
              <i className="bi bi-images kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">Completed Tooling Gallery</span>
            </button>

            <button
              type="button"
              className="kpc-sidebar-item"
              onClick={() => jumpTo('contact')}
            >
              <i className="bi bi-geo-alt kpc-sidebar-icon"></i>
              <span className="kpc-sidebar-label flex-grow-1 text-start">Odhav GIDC Plant &amp; Contact</span>
            </button>
          </div>

          <div className="kpc-sidebar-footer">
            {user ? (
              <div className="d-grid gap-2">
                <div className="small text-white-50 font-mono text-truncate px-1">
                  Signed in: <strong className="text-white">{shortName}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-kpc-amber fw-semibold"
                  onClick={() => {
                    onCloseMobile?.();
                    onGoDashboard?.();
                  }}
                >
                  <i className="bi bi-speedometer2 me-1"></i>Go to Dashboard
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light"
                  onClick={() => {
                    onCloseMobile?.();
                    onLogout?.();
                  }}
                >
                  <i className="bi bi-box-arrow-right me-1"></i>Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-kpc-amber w-100 fw-semibold"
                onClick={() => {
                  onCloseMobile?.();
                  onOpenAuth?.('CUSTOMER');
                }}
              >
                <i className="bi bi-person-check me-1"></i>Sign In / Register
              </button>
            )}
          </div>
        </aside>
      </>
    );
  }

  // Persistent Left Sidebar for Admin, Customer & Employee Portals
  return (
    <>
      {mobileOpen && (
        <div
          className="kpc-sidebar-backdrop d-lg-none"
          onClick={() => onCloseMobile?.()}
          aria-hidden="true"
        />
      )}
      <aside
        className={`kpc-sidebar kpc-sidebar-portal ${collapsed ? 'collapsed' : ''} ${
          mobileOpen ? 'mobile-open' : ''
        }`}
        aria-label={`${role} Portal Sidebar`}
      >
        <div className="kpc-sidebar-header d-flex justify-content-between align-items-center">
          {!collapsed && (
            <div className="overflow-hidden">
              <div className="font-mono text-kpc-amber fw-bold" style={{ fontSize: '0.68rem', letterSpacing: '0.06em' }}>
                {role} WORKSPACE
              </div>
              <div className="text-white fw-semibold small text-truncate">{shortName}</div>
              {user?.email && (
                <div className="text-white-50 font-mono text-truncate" style={{ fontSize: '0.68rem' }}>
                  {user.email}
                </div>
              )}
            </div>
          )}
          {collapsed && (
            <span
              className="d-inline-flex align-items-center justify-content-center rounded-2 mx-auto text-white"
              style={{
                width: '34px',
                height: '34px',
                backgroundColor: 'rgba(2, 132, 199, 0.28)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
              }}
              title={`${role} Workspace`}
              aria-label={`${role} Workspace`}
            >
              <i
                className={`bi ${
                  role === 'ADMIN'
                    ? 'bi-shield-check'
                    : role === 'EMPLOYEE'
                    ? 'bi-wrench-adjustable'
                    : 'bi-building-check'
                }`}
              ></i>
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline-light border-0 d-lg-none"
            onClick={() => onCloseMobile?.()}
            aria-label="Close Sidebar"
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        <nav className="kpc-sidebar-body">
          {groups.map((grp) => (
            <div key={grp.heading} className="mb-2">
              {!collapsed && <div className="kpc-sidebar-group-label">{grp.heading}</div>}
              <div className="d-flex flex-column gap-0">
                {grp.items.map((item) => {
                  const isActive = activeKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      className={`kpc-sidebar-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        onSelect?.(item.key);
                        onCloseMobile?.();
                      }}
                    >
                      <i className={`bi ${item.icon} kpc-sidebar-icon`}></i>
                      {!collapsed && (
                        <>
                          <span className="kpc-sidebar-label flex-grow-1 text-start">{item.label}</span>
                          {item.badge !== undefined && item.badge !== null && Number(item.badge) > 0 && (
                            <span className={`kpc-sidebar-badge ${isActive ? 'active' : ''}`}>
                              {item.badge}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="kpc-sidebar-footer">
          <button
            type="button"
            className="kpc-sidebar-item w-100 mb-1"
            title={collapsed ? 'Back to Public Home' : undefined}
            onClick={() => {
              onCloseMobile?.();
              onGoPublicHome?.();
            }}
          >
            <i className="bi bi-house-door kpc-sidebar-icon text-kpc-amber"></i>
            {!collapsed && (
              <span className="kpc-sidebar-label text-start">
                {role === 'CUSTOMER' ? 'Browse Pattern Catalogue' : 'Back to Public Home'}
              </span>
            )}
          </button>
          <button
            type="button"
            className="kpc-sidebar-item w-100 text-danger-subtle"
            title={collapsed ? 'Sign Out' : undefined}
            onClick={() => {
              onCloseMobile?.();
              onLogout?.();
            }}
          >
            <i className="bi bi-box-arrow-right kpc-sidebar-icon"></i>
            {!collapsed && <span className="kpc-sidebar-label text-start">Sign Out</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
