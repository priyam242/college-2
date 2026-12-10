import React from 'react';

export default function SubTabBar({ tabs = [], activeKey, onChange, rightSlot = null }) {
  return (
    <div className="kpc-subtab-bar d-flex flex-wrap justify-content-between align-items-center gap-2">
      <div className="kpc-subtab-list d-flex flex-wrap align-items-center gap-2" role="tablist">
        {tabs.map((item) => {
          const isActive = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-subtab={item.key}
              className={`kpc-subtab-btn ${isActive ? 'active' : ''}`}
              onClick={() => onChange?.(item.key)}
            >
              {item.icon && <i className={`bi ${item.icon} me-1`} aria-hidden="true"></i>}
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== null && (
                <span className={`kpc-subtab-badge ${item.badgeClass || ''}`}>{item.badge}</span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="d-flex align-items-center gap-2 flex-wrap">{rightSlot}</div>}
    </div>
  );
}
