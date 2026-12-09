import React, { useEffect, useState } from 'react';
import { KPC_BRAND } from './constants';
import { apiFetch, clearTabAuth, getTabAuth } from './services/api';
import { realtimeBus } from './services/realtime';
import Navbar from './components/Navbar';
import AuthModal from './components/AuthModal';
import VisitorPortal from './components/VisitorPortal';
import CustomerPortal from './components/CustomerPortal';
import EmployeePortal from './components/EmployeePortal';
import AdminPortal from './components/AdminPortal';

export default function App() {
  const [user, setUser] = useState(() => getTabAuth().user);
  const [activeView, setActiveView] = useState(() => (getTabAuth().user ? 'portal' : 'visitor'));
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [liveToast, setLiveToast] = useState(null);
  const [prefilledProduct, setPrefilledProduct] = useState(null);
  const [companyInfo, setCompanyInfo] = useState(null);

  const loadCompanyInfo = async () => {
    try {
      const data = await apiFetch('/api/auth/company');
      setCompanyInfo(data);
    } catch {
      // fallback to constants
    }
  };

  const loadNotifications = async () => {
    const { token } = getTabAuth();
    if (!token) {
      setNotifications([]);
      return;
    }
    try {
      const data = await apiFetch('/api/billing/notifications');
      setNotifications(data);
    } catch {
      // ignore if token expired
    }
  };

  useEffect(() => {
    const { token } = getTabAuth();
    if (token) {
      apiFetch('/api/auth/me')
        .then((u) => {
          setUser(u);
          loadNotifications();
        })
        .catch(() => {
          clearTabAuth();
          setUser(null);
          setActiveView('visitor');
        });
    }

    loadCompanyInfo();

    let toastTimer = null;
    const unsubStatus = realtimeBus.subscribeStatus(setWsConnected);
    const unsubEvents = realtimeBus.subscribe((msg) => {
      setRefreshTrigger((prev) => prev + 1);
      loadNotifications();
      loadCompanyInfo();
      const evt = msg?.event || '';
      const ignoredEvents = new Set(['USER_LOGIN', 'PASSWORD_CHANGED', 'USER_PASSWORD_RESET', 'SERVER_SYNC', 'PONG']);
      if (evt && !ignoredEvents.has(evt)) {
        setLiveToast({
          event: evt,
          source: msg.source || 'realtime',
          time: new Date().toLocaleTimeString(),
        });
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => setLiveToast(null), 3500);
      }
    });

    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      unsubStatus();
      unsubEvents();
    };
  }, []);

  const handleLoginSuccess = (loggedUser) => {
    setUser(loggedUser);
    setActiveView('portal');
    loadNotifications();
  };

  const handleLogout = () => {
    clearTabAuth();
    setUser(null);
    setNotifications([]);
    setActiveView('visitor');
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/billing/notifications/read-all', { method: 'POST' });
      loadNotifications();
    } catch {
      // ignore
    }
  };

  const renderPortal = () => {
    if (!user) return null;
    if (user.role_name === 'ADMIN') {
      return <AdminPortal user={user} refreshTrigger={refreshTrigger} />;
    }
    if (user.role_name === 'EMPLOYEE') {
      return <EmployeePortal user={user} refreshTrigger={refreshTrigger} />;
    }
    return (
      <CustomerPortal
        user={user}
        refreshTrigger={refreshTrigger}
        prefilledProduct={prefilledProduct}
        onClearPrefill={() => setPrefilledProduct(null)}
      />
    );
  };

  return (
    <div className="min-vh-100 d-flex flex-column">
      <Navbar
        user={user}
        activeView={activeView}
        setActiveView={setActiveView}
        wsConnected={wsConnected}
        notifications={notifications}
        onMarkAllRead={handleMarkAllRead}
        onOpenAuth={() => setShowAuthModal(true)}
        onLogout={handleLogout}
        customLogoUrl={companyInfo?.logo_url}
      />

      {liveToast && (
        <div
          className="position-fixed end-0 me-3 p-3 rounded shadow-lg text-white bg-kpc-slate border border-2 no-print"
          style={{ top: '78px', zIndex: 1045, borderColor: '#0284C7', minWidth: '285px', maxWidth: '360px' }}
          role="status"
        >
          <div className="d-flex justify-content-between align-items-center gap-2">
            <span className="badge bg-kpc-cobalt font-mono">PORTAL UPDATE</span>
            <div className="d-flex align-items-center gap-2">
              <small className="text-white-50 font-mono">{liveToast.time}</small>
              <button
                type="button"
                className="btn-close btn-close-white btn-sm"
                aria-label="Close alert"
                onClick={() => setLiveToast(null)}
              ></button>
            </div>
          </div>
          <div className="small fw-semibold mt-1">Status updated: {liveToast.event.replace(/_/g, ' ')}</div>
        </div>
      )}

      <main className="flex-grow-1">
        {activeView === 'portal' && user ? (
          renderPortal()
        ) : (
          <VisitorPortal
            user={user}
            companyInfo={companyInfo}
            refreshTrigger={refreshTrigger}
            onOpenAuth={() => setShowAuthModal(true)}
            onGoToPortal={() => setActiveView('portal')}
            onRequestCustomRFQ={(prod) => {
              setPrefilledProduct(prod);
              setActiveView('portal');
            }}
          />
        )}
      </main>

      <footer className="bg-kpc-slate text-white py-4 mt-auto border-top border-secondary no-print">
        <div className="container">
          <div className="row g-3 align-items-center small">
            <div className="col-md-6">
              <div className="fw-bold fs-6">
                {KPC_BRAND.name} ({KPC_BRAND.initials})
              </div>
              <div className="text-white-50">{KPC_BRAND.tagline}</div>
              <div>{KPC_BRAND.address}</div>
            </div>
            <div className="col-md-6 text-md-end">
              <div className="font-mono">
                <strong>Tel:</strong> {KPC_BRAND.phoneLandline} | <strong>Mob:</strong> {KPC_BRAND.phoneMobile}
              </div>
              <div className="font-mono">
                <strong>GSTIN:</strong> {KPC_BRAND.gstin}
              </div>
              <div className="mt-1">
                <a
                  href="https://wa.me/919979231737?text=Hello%20Khodel%20Pattern%20Craft,%20I%20would%20like%20to%20discuss%20a%20pattern%20tooling%20RFQ."
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-outline-success text-white border-success"
                >
                  <i className="bi bi-whatsapp me-1 text-success"></i>WhatsApp Quote Desk (+91 9979231737)
                </a>
              </div>
            </div>
          </div>
        </div>
      </footer>

      <AuthModal
        show={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onLoginSuccess={handleLoginSuccess}
      />
    </div>
  );
}
