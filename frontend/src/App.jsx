import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, getTabAuth, setTabAuth, clearTabAuth } from './services/api';
import { realtimeBus } from './services/realtime';
import Navbar from './components/Navbar';
import AuthModal from './components/AuthModal';
import VisitorPortal from './components/VisitorPortal';
import ProductDetailPage from './components/ProductDetailPage';
import CustomerPortal from './components/CustomerPortal';
import EmployeePortal from './components/EmployeePortal';
import AdminPortal from './components/AdminPortal';
import Sidebar from './components/Sidebar';

const HOME_BUNDLE_CACHE_KEY = 'kpc_home_bundle_v1';
let memoryHomeBundle = null;

function readInitialHomeBundle() {
  if (memoryHomeBundle) return memoryHomeBundle;
  try {
    const raw = sessionStorage.getItem(HOME_BUNDLE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.company) {
        memoryHomeBundle = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore cache parse issues
  }
  return null;
}

export default function App() {
  const initialBundle = useMemo(() => readInitialHomeBundle(), []);
  const [user, setUser] = useState(() => getTabAuth().user || null);
  const [viewMode, setViewMode] = useState(() => {
    const saved = getTabAuth().user;
    return saved?.role_name === 'ADMIN' || saved?.role_name === 'EMPLOYEE' ? 'portal' : 'home';
  });
  const [requestedPortalTab, setRequestedPortalTab] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [scrollSeq, setScrollSeq] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [publicCategory, setPublicCategory] = useState('ALL');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [authModal, setAuthModal] = useState({ open: false, tab: 'login', defaultRole: 'CUSTOMER' });
  const [pendingPatternInquiry, setPendingPatternInquiry] = useState(null);
  const [prefilledRfqProduct, setPrefilledRfqProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [companyInfo, setCompanyInfo] = useState(() => initialBundle?.company || null);
  const [categories, setCategories] = useState(() => initialBundle?.categories || []);
  const [products, setProducts] = useState(() => initialBundle?.products || []);
  const [siteMedia, setSiteMedia] = useState(() => initialBundle?.media_assets || []);
  const [activeInquiryCount, setActiveInquiryCount] = useState(0);

  const toastTimerRef = useRef(null);

  const notifyToast = useCallback((message, variant = 'success') => {
    setToast({ message, variant });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const loadPublicCatalogue = useCallback(async () => {
    try {
      const bundle = await apiFetch('/api/catalogue/home-bundle');
      memoryHomeBundle = bundle;
      try {
        sessionStorage.setItem(HOME_BUNDLE_CACHE_KEY, JSON.stringify(bundle));
      } catch {
        // Ignore quota errors
      }
      setCompanyInfo(bundle.company || null);
      setCategories(Array.isArray(bundle.categories) ? bundle.categories : []);
      setProducts(Array.isArray(bundle.products) ? bundle.products : []);
      setSiteMedia(Array.isArray(bundle.media_assets) ? bundle.media_assets : []);
    } catch {
      // Keep cached / current UI responsive during background refresh retries
    }
  }, []);

  const loadCustomerSummary = useCallback(async (activeUser) => {
    if (!activeUser || activeUser.role_name !== 'CUSTOMER') {
      setActiveInquiryCount(0);
      return;
    }
    try {
      const [rfqs, orders, quotes] = await Promise.all([
        apiFetch('/api/rfqs'),
        apiFetch('/api/orders'),
        apiFetch('/api/quotations'),
      ]);
      const openRfqs = rfqs.filter((r) => !['CANCELLED', 'CLOSED', 'ACCEPTED'].includes(r.status)).length;
      const openQuotes = quotes.filter((q) => q.status === 'SENT').length;
      const openOrders = orders.filter((o) => !['ORDER_COMPLETED', 'CANCELLED'].includes(o.status)).length;
      setActiveInquiryCount(openRfqs + openQuotes + openOrders);
    } catch {
      // Ignore badge sync errors
    }
  }, []);

  useEffect(() => {
    loadPublicCatalogue();
  }, [loadPublicCatalogue, refreshTrigger]);

  useEffect(() => {
    const { token } = getTabAuth();
    if (!token) {
      setUser(null);
      setActiveInquiryCount(0);
      return;
    }
    apiFetch('/api/auth/me')
      .then((me) => {
        setTabAuth(token, me);
        setUser(me);
        loadCustomerSummary(me);
      })
      .catch(() => {
        clearTabAuth();
        setUser(null);
        setActiveInquiryCount(0);
      });
  }, [loadCustomerSummary]);

  useEffect(() => {
    const unsub = realtimeBus.subscribe((evt) => {
      const evtName = evt?.event || evt?.event_type;
      if (!evtName) return;
      if (
        [
          'SERVER_SYNC',
          'CATALOGUE_UPDATED',
          'MEDIA_UPDATED',
          'COMPANY_UPDATED',
          'RFQ_SUBMITTED',
          'RFQ_CANCELLED',
          'QUOTATION_SENT',
          'QUOTATION_DECISION',
          'ORDER_CREATED',
          'ORDER_CANCELLED',
          'PRODUCTION_UPDATED',
          'JOB_ASSIGNED',
          'PAYMENT_RECORDED',
          'INVENTORY_UPDATED',
        ].includes(evtName)
      ) {
        setRefreshTrigger((n) => n + 1);
        if (user?.role_name === 'CUSTOMER') {
          loadCustomerSummary(user);
        }
      }
    });
    return () => unsub();
  }, [user, loadCustomerSummary]);

  const submitPatternRfqNow = async (payload, files = []) => {
    const fd = new FormData();
    Object.entries(payload).forEach(([k, v]) => {
      if (k === 'core_box_required') {
        fd.append(k, v ? 'true' : 'false');
        return;
      }
      if (v !== '' && v !== null && v !== undefined) {
        fd.append(k, String(v));
      }
    });
    for (const f of files || []) {
      fd.append('files', f);
    }
    const created = await apiFetch('/api/rfqs', { method: 'POST', body: fd });
    realtimeBus.publishLocal('RFQ_SUBMITTED', created);
    notifyToast(`Pattern Order Inquiry ${created.rfq_number} submitted! Admin notified for Official GST Quote.`, 'success');
    setRequestedPortalTab({ tab: 'rfq', ts: Date.now() });
    setViewMode('portal');
    setRefreshTrigger((n) => n + 1);
    return created;
  };

  const handleSubmitPatternInquiry = async (payload, files = []) => {
    const { token, user: curUser } = getTabAuth();
    if (!token || !curUser) {
      setPendingPatternInquiry({ payload, files });
      setAuthModal({ open: true, tab: 'login', defaultRole: 'CUSTOMER' });
      notifyToast('Please sign in or register as a Customer to submit your Pattern Order Inquiry.', 'info');
      return null;
    }
    if (curUser.role_name !== 'CUSTOMER') {
      notifyToast('Switch to a Customer account to place customer pattern inquiries.', 'warning');
      return null;
    }
    try {
      return await submitPatternRfqNow(payload, files);
    } catch (err) {
      notifyToast(err.message || 'Could not submit pattern inquiry', 'danger');
      return null;
    }
  };

  const handleAuthSuccess = async (loggedInUser) => {
    setUser(loggedInUser);
    setAuthModal({ open: false, tab: 'login', defaultRole: 'CUSTOMER' });
    loadCustomerSummary(loggedInUser);

    if (pendingPatternInquiry && loggedInUser.role_name === 'CUSTOMER') {
      const pending = pendingPatternInquiry;
      setPendingPatternInquiry(null);
      try {
        await submitPatternRfqNow(pending.payload, pending.files);
        return;
      } catch (err) {
        notifyToast(err.message || 'Pattern inquiry submission error', 'danger');
      }
    }

    notifyToast(`Welcome, ${loggedInUser.full_name}`, 'success');
    if (loggedInUser.role_name === 'ADMIN' || loggedInUser.role_name === 'EMPLOYEE') {
      setViewMode('portal');
      setRequestedPortalTab({
        tab: loggedInUser.role_name === 'ADMIN' ? 'rfqs' : 'jobs',
        ts: Date.now(),
      });
    } else if (viewMode === 'custom_rfq') {
      setRequestedPortalTab({ tab: 'rfq', ts: Date.now() });
      setViewMode('portal');
    } else {
      setRequestedPortalTab({ tab: 'orders', ts: Date.now() });
      setViewMode('portal');
    }
  };

  const loadNotifications = useCallback(async (activeUser) => {
    if (!activeUser) {
      setNotifications([]);
      return;
    }
    try {
      const notifs = await apiFetch('/api/billing/notifications');
      setNotifications(Array.isArray(notifs) ? notifs : []);
    } catch {
      // Ignore notification fetch failure during cold start
    }
  }, []);

  useEffect(() => {
    loadNotifications(user);
  }, [user, refreshTrigger, loadNotifications]);

  const handleMarkNotifsRead = async () => {
    if (!user) return;
    try {
      await apiFetch('/api/billing/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // Ignore
    }
  };

  const handleLogout = () => {
    clearTabAuth();
    setUser(null);
    setNotifications([]);
    setActiveInquiryCount(0);
    setPendingPatternInquiry(null);
    setSelectedProduct(null);
    setMobileSidebarOpen(false);
    setPublicCategory('ALL');
    setViewMode('home');
    notifyToast('Signed out successfully', 'info');
  };

  const handleLogoGoHome = () => {
    setMobileSidebarOpen(false);
    setSelectedProduct(null);
    setSearchTerm('');
    setPublicCategory('ALL');
    setViewMode('home');
    if (window.location.hash || window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleToggleSidebar = () => {
    if (viewMode === 'portal' && user) {
      if (window.innerWidth >= 992) {
        setSidebarCollapsed((prev) => !prev);
      } else {
        setMobileSidebarOpen((prev) => !prev);
      }
      return;
    }
    setMobileSidebarOpen((prev) => !prev);
  };

  const handleNavigateView = (nextView) => {
    setMobileSidebarOpen(false);
    if (nextView === 'custom_rfq') {
      handleRequestCustomRfq(null);
      return;
    }
    setSelectedProduct(null);
    setViewMode(nextView);
    setScrollSeq((s) => s + 1);
    if (nextView === 'home') {
      setSearchTerm('');
      setPublicCategory('ALL');
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectPublicCategory = (catKey) => {
    setPublicCategory(catKey);
    setSelectedProduct(null);
    setViewMode('all_products');
    setScrollSeq((s) => s + 1);
  };

  const handleNavigatePortalTab = (tabKey) => {
    setRequestedPortalTab({ tab: tabKey, ts: Date.now() });
    setViewMode('portal');
  };

  const handleSearchSubmit = () => {
    setSelectedProduct(null);
    setViewMode('all_products');
    setScrollSeq((s) => s + 1);
  };

  const handleOpenProductDetail = (prod) => {
    setSelectedProduct(prod);
    setViewMode('product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRequestCustomRfq = (prod = null) => {
    if (prod) setPrefilledRfqProduct(prod);
    if (!user) {
      setAuthModal({ open: true, tab: 'login', defaultRole: 'CUSTOMER' });
      notifyToast('Sign in or create a Customer account to upload your CAD drawing.', 'info');
      return;
    }
    if (user.role_name === 'CUSTOMER') {
      setRequestedPortalTab({ tab: 'rfq', ts: Date.now() });
      setViewMode('portal');
    } else {
      setViewMode('portal');
    }
  };

  const logoUrl = useMemo(() => {
    if (companyInfo?.logo_url) return companyInfo.logo_url;
    const logoAsset = siteMedia.find((m) => m.section_key === 'LOGO' && m.is_active);
    return logoAsset?.image_url || null;
  }, [companyInfo, siteMedia]);

  const syncedSelectedProduct = useMemo(() => {
    if (!selectedProduct) return null;
    return products.find((p) => p.id === selectedProduct.id) || selectedProduct;
  }, [products, selectedProduct]);

  return (
    <div className="min-vh-100 d-flex flex-column" style={{ backgroundColor: '#F8FAFC' }}>
      <Navbar
        user={user}
        viewMode={viewMode}
        notifications={notifications}
        onLogoGoHome={handleLogoGoHome}
        onToggleSidebar={handleToggleSidebar}
        onGoPublicHome={handleLogoGoHome}
        onGoDashboard={() => {
          setMobileSidebarOpen(false);
          setViewMode('portal');
        }}
        onOpenPortalTab={handleNavigatePortalTab}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        onSearchSubmit={handleSearchSubmit}
        onMarkNotifsRead={handleMarkNotifsRead}
        onOpenAuth={(defaultRole = 'CUSTOMER') =>
          setAuthModal({ open: true, tab: 'login', defaultRole })
        }
        onLogout={handleLogout}
      />

      {!(viewMode === 'portal' && user) && (
        <Sidebar
          mode="drawer"
          user={user}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onGoPublicHome={handleLogoGoHome}
          onGoDashboard={() => setViewMode('portal')}
          onOpenAuth={(defaultRole = 'CUSTOMER') =>
            setAuthModal({ open: true, tab: 'login', defaultRole })
          }
          onLogout={handleLogout}
          categories={categories}
          activeCategory={publicCategory}
          onSelectPublicCategory={handleSelectPublicCategory}
          onNavigateSection={(secKey) => {
            setSelectedProduct(null);
            setViewMode(secKey);
            setScrollSeq((s) => s + 1);
          }}
          onOpenCustomRfq={() => handleRequestCustomRfq(null)}
        />
      )}

      {/* Non-blocking Top-Right Action Toast */}
      {toast && (
        <div
          className="position-fixed top-0 end-0 p-3"
          style={{ zIndex: 1085, marginTop: '68px', maxWidth: '390px' }}
        >
          <div className={`alert alert-${toast.variant} shadow-lg d-flex align-items-center justify-content-between gap-2 py-2 px-3 mb-0 small fw-semibold`}>
            <span>{toast.message}</span>
            <button type="button" className="btn-close btn-sm" onClick={() => setToast(null)}></button>
          </div>
        </div>
      )}

      <main className="flex-grow-1">
        {viewMode === 'portal' && user ? (
          user.role_name === 'ADMIN' ? (
            <AdminPortal
              user={user}
              refreshTrigger={refreshTrigger}
              requestedTab={requestedPortalTab}
              sidebarCollapsed={sidebarCollapsed}
              mobileSidebarOpen={mobileSidebarOpen}
              onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
              onGoPublicHome={handleLogoGoHome}
              onLogout={handleLogout}
            />
          ) : user.role_name === 'EMPLOYEE' ? (
            <EmployeePortal
              user={user}
              refreshTrigger={refreshTrigger}
              requestedTab={requestedPortalTab}
              sidebarCollapsed={sidebarCollapsed}
              mobileSidebarOpen={mobileSidebarOpen}
              onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
              onGoPublicHome={handleLogoGoHome}
              onLogout={handleLogout}
            />
          ) : (
            <CustomerPortal
              user={user}
              refreshTrigger={refreshTrigger}
              prefilledProduct={prefilledRfqProduct}
              onClearPrefill={() => setPrefilledRfqProduct(null)}
              requestedTab={requestedPortalTab}
              sidebarCollapsed={sidebarCollapsed}
              mobileSidebarOpen={mobileSidebarOpen}
              onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
              onGoPublicHome={handleLogoGoHome}
              onLogout={handleLogout}
            />
          )
        ) : viewMode === 'product' && syncedSelectedProduct ? (
          <ProductDetailPage
            product={syncedSelectedProduct}
            companyInfo={companyInfo}
            onBack={() => handleNavigateView('all_products')}
            onSubmitPatternInquiry={handleSubmitPatternInquiry}
          />
        ) : (
          <VisitorPortal
            user={user}
            companyInfo={companyInfo}
            initialCategories={categories}
            initialProducts={products}
            initialMediaAssets={siteMedia}
            refreshTrigger={refreshTrigger}
            externalSearch={searchTerm}
            externalCategory={publicCategory}
            storeSection={viewMode}
            scrollSeq={scrollSeq}
            onOpenAuth={(tab = 'login') => setAuthModal({ open: true, tab, defaultRole: 'CUSTOMER' })}
            onRequestCustomRFQ={handleRequestCustomRfq}
            onGoToPortal={() => setViewMode('portal')}
            onOpenProductDetail={handleOpenProductDetail}
            onNavigateView={handleNavigateView}
          />
        )}
      </main>

      {authModal.open && (
        <AuthModal
          show={authModal.open}
          initialRole={authModal.defaultRole}
          onClose={() => setAuthModal({ open: false, tab: 'login', defaultRole: 'CUSTOMER' })}
          onLoginSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}
