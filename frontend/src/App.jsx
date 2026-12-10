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
import AdminLoginPage from './components/AdminLoginPage';
import Sidebar from './components/Sidebar';

const HOME_BUNDLE_CACHE_KEY = 'kpc_home_bundle_v11';
let memoryHomeBundle = null;

function invalidateHomeBundleCache() {
  memoryHomeBundle = null;
  try {
    localStorage.removeItem(HOME_BUNDLE_CACHE_KEY);
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('kpc_home_bundle_')) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore cache clear issues
  }
}

function readInitialHomeBundle() {
  if (memoryHomeBundle) return memoryHomeBundle;
  try {
    const raw = localStorage.getItem(HOME_BUNDLE_CACHE_KEY);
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

function parseInitialRoute(savedUser) {
  const pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  if (pathname === '/admin-login' || params.get('view') === 'admin-login' || params.get('admin') === 'login') {
    if (savedUser?.role_name === 'ADMIN') {
      return { viewMode: 'portal', productId: null, portalTab: 'dashboard' };
    }
    return { viewMode: 'admin_login', productId: null, portalTab: null };
  }
  const prodParam = params.get('product');
  if (prodParam) {
    return { viewMode: 'product', productId: Number(prodParam), portalTab: null };
  }
  const portalParam = params.get('portal');
  const tabParam = params.get('tab');
  if (portalParam && savedUser) {
    return { viewMode: 'portal', productId: null, portalTab: tabParam || null };
  }
  const viewParam = params.get('view');
  if (viewParam) {
    const mapped =
      viewParam === 'catalogue'
        ? 'all_products'
        : viewParam === 'gallery'
        ? 'portfolio'
        : viewParam;
    return { viewMode: mapped, productId: null, portalTab: null };
  }
  return {
    viewMode: savedUser?.role_name === 'ADMIN' || savedUser?.role_name === 'EMPLOYEE' ? 'portal' : 'home',
    productId: null,
    portalTab: null,
  };
}

function buildUrlForState(nextViewMode, productId = null, portalTab = null, activeUser = null) {
  if (nextViewMode === 'admin_login') {
    return '/admin-login';
  }
  if (nextViewMode === 'product' && productId) {
    return `/?product=${productId}`;
  }
  if (nextViewMode === 'portal') {
    const roleSlug = (activeUser?.role_name || 'customer').toLowerCase();
    return portalTab
      ? `/?portal=${roleSlug}&tab=${encodeURIComponent(portalTab)}`
      : `/?portal=${roleSlug}`;
  }
  if (nextViewMode && nextViewMode !== 'home') {
    const viewSlug = nextViewMode === 'all_products' ? 'catalogue' : nextViewMode;
    return `/?view=${encodeURIComponent(viewSlug)}`;
  }
  return '/';
}

export default function App() {
  const initialBundle = useMemo(() => readInitialHomeBundle(), []);
  const initialUser = useMemo(() => getTabAuth().user || null, []);
  const initialRoute = useMemo(() => parseInitialRoute(initialUser), [initialUser]);
  const [user, setUser] = useState(() => initialUser);
  const [viewMode, setViewMode] = useState(() => initialRoute.viewMode);
  const [requestedPortalTab, setRequestedPortalTab] = useState(() =>
    initialRoute.portalTab ? { tab: initialRoute.portalTab, ts: Date.now() } : null
  );
  const [selectedProduct, setSelectedProduct] = useState(() => {
    if (initialRoute.productId && initialBundle?.products) {
      return initialBundle.products.find((p) => Number(p.id) === Number(initialRoute.productId)) || null;
    }
    return null;
  });
  const [pendingRouteProductId, setPendingRouteProductId] = useState(() => initialRoute.productId);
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
  const [publicSyncSeq, setPublicSyncSeq] = useState(0);
  const [initialBootstrap, setInitialBootstrap] = useState(null);

  const [companyInfo, setCompanyInfo] = useState(() => initialBundle?.company || null);
  const [categories, setCategories] = useState(() => initialBundle?.categories || []);
  const [products, setProducts] = useState(() => initialBundle?.products || []);
  const [siteMedia, setSiteMedia] = useState(() => initialBundle?.media_assets || []);
  const [activeInquiryCount, setActiveInquiryCount] = useState(0);

  const toastTimerRef = useRef(null);
  const skipPortalFetchRef = useRef(false);

  const notifyToast = useCallback((message, variant = 'success') => {
    setToast({ message, variant });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const loadPublicCatalogue = useCallback(async () => {
    try {
      const bundle = await apiFetch('/api/catalogue/home-bundle', { cache: 'no-store' });
      memoryHomeBundle = bundle;
      try {
        localStorage.setItem(HOME_BUNDLE_CACHE_KEY, JSON.stringify(bundle));
      } catch {
        // Ignore quota errors
      }
      setCompanyInfo(bundle.company || null);
      setCategories(Array.isArray(bundle.categories) ? bundle.categories : []);
      const loadedProducts = Array.isArray(bundle.products) ? bundle.products : [];
      setProducts(loadedProducts);
      setSiteMedia(Array.isArray(bundle.media_assets) ? bundle.media_assets : []);
      if (pendingRouteProductId && loadedProducts.length > 0) {
        const matched = loadedProducts.find((p) => Number(p.id) === Number(pendingRouteProductId));
        if (matched) {
          setSelectedProduct(matched);
          setViewMode('product');
        }
        setPendingRouteProductId(null);
      }
    } catch {
      // Keep cached / current UI responsive during background refresh retries
    }
  }, [pendingRouteProductId]);

  const handlePublicDataSynced = useCallback((boot) => {
    if (!boot) return;
    invalidateHomeBundleCache();
    const nextCompany = boot.company || null;
    const nextCategories = Array.isArray(boot.categories)
      ? boot.categories.filter((c) => !c.status || c.status === 'ACTIVE')
      : null;
    const nextProducts = Array.isArray(boot.products)
      ? boot.products.filter((p) => !p.status || p.status === 'ACTIVE')
      : null;
    const nextMedia = Array.isArray(boot.media_assets)
      ? boot.media_assets.filter((m) => m.is_active !== false)
      : null;

    if (nextCompany) setCompanyInfo(nextCompany);
    if (nextCategories) setCategories(nextCategories);
    if (nextProducts) setProducts(nextProducts);
    if (nextMedia) setSiteMedia(nextMedia);
    setPublicSyncSeq((n) => n + 1);
  }, []);

  const pushRouteState = useCallback(
    (nextViewMode, productId = null, portalTab = null, replace = false, explicitUser = null) => {
      const targetUrl = buildUrlForState(nextViewMode, productId, portalTab, explicitUser ?? user);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull === targetUrl) return;
      if (replace) {
        window.history.replaceState({ viewMode: nextViewMode, productId, portalTab }, '', targetUrl);
      } else {
        window.history.pushState({ viewMode: nextViewMode, productId, portalTab }, '', targetUrl);
      }
    },
    [user]
  );

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseInitialRoute(getTabAuth().user || user);
      if (parsed.viewMode === 'product' && parsed.productId) {
        const matched = products.find((p) => Number(p.id) === Number(parsed.productId));
        setSelectedProduct(matched || null);
        setPendingRouteProductId(matched ? null : parsed.productId);
        setViewMode('product');
      } else {
        setSelectedProduct(null);
        setPendingRouteProductId(null);
        setViewMode(parsed.viewMode);
        if (parsed.portalTab) {
          setRequestedPortalTab({ tab: parsed.portalTab, ts: Date.now() });
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [products, user]);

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
  }, [loadPublicCatalogue, refreshTrigger, publicSyncSeq]);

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
        if (viewMode !== 'portal') {
          loadCustomerSummary(me);
        }
      })
      .catch(() => {
        clearTabAuth();
        setUser(null);
        setActiveInquiryCount(0);
      });
  }, []);

  useEffect(() => {
    const unsub = realtimeBus.subscribe((evt) => {
      const evtName = evt?.event || evt?.event_type;
      if (!evtName) return;
      if (['CATALOGUE_UPDATED', 'MEDIA_UPDATED', 'COMPANY_UPDATED'].includes(evtName)) {
        invalidateHomeBundleCache();
        setPublicSyncSeq((n) => n + 1);
        if (evt?.source !== 'local_tab') {
          setRefreshTrigger((n) => n + 1);
        }
        return;
      }
      if (
        [
          'SERVER_SYNC',
          'RFQ_SUBMITTED',
          'RFQ_CANCELLED',
          'QUOTATION_SENT',
          'QUOTATION_DECISION',
          'ORDER_CREATED',
          'ORDER_DIRECT_CREATED',
          'ORDER_CANCELLED',
          'PRODUCTION_UPDATED',
          'PRODUCTION_ISSUE',
          'PRODUCTION_ISSUE_RESOLVED',
          'JOB_ASSIGNED',
          'PAYMENT_RECORDED',
          'INVENTORY_UPDATED',
          'INQUIRY_CREATED',
          'INQUIRY_UPDATED',
          'COMPLAINT_CREATED',
          'COMPLAINT_UPDATED',
          'USER_CREATED',
          'USER_STATUS_UPDATED',
          'USER_DELETED',
        ].includes(evtName)
      ) {
        if (evt?.source !== 'local_tab') {
          setRefreshTrigger((n) => n + 1);
        }
        if (user?.role_name === 'CUSTOMER') {
          loadCustomerSummary(user);
        }
      }
    });
    return () => unsub();
  }, [user, loadCustomerSummary]);

  const submitPatternRfqNow = async (payload, files = [], explicitUser = null) => {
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
    setSelectedProduct(null);
    setPendingRouteProductId(null);
    setRequestedPortalTab({ tab: 'quotes', subTab: 'inquiries', ts: Date.now() });
    setViewMode('portal');
    pushRouteState('portal', null, 'quotes', false, explicitUser);
    setRefreshTrigger((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  useEffect(() => {
    const onRevoked = (evt) => {
      clearTabAuth();
      setUser(null);
      setActiveInquiryCount(0);
      setSelectedProduct(null);
      setPendingRouteProductId(null);
      setViewMode('home');
      pushRouteState('home', null, null, true);
      notifyToast(
        evt?.detail?.message || 'Your account session was revoked or deactivated by administration.',
        'warning'
      );
    };
    window.addEventListener('kpc:session-revoked', onRevoked);
    return () => window.removeEventListener('kpc:session-revoked', onRevoked);
  }, [notifyToast, pushRouteState]);

  const handleAuthSuccess = async (loggedInUser, inlineBootstrap = null) => {
    skipPortalFetchRef.current = true;
    setInitialBootstrap(inlineBootstrap || null);
    if (Array.isArray(inlineBootstrap?.notifications)) {
      setNotifications(inlineBootstrap.notifications);
    }
    setUser(loggedInUser);
    setAuthModal({ open: false, tab: 'login', defaultRole: 'CUSTOMER' });

    if (pendingPatternInquiry && loggedInUser.role_name === 'CUSTOMER') {
      const pending = pendingPatternInquiry;
      setPendingPatternInquiry(null);
      try {
        await submitPatternRfqNow(pending.payload, pending.files, loggedInUser);
        return;
      } catch (err) {
        notifyToast(err.message || 'Pattern inquiry submission error', 'danger');
      }
    }

    notifyToast(`Welcome, ${loggedInUser.full_name}`, 'success');
    const defTab =
      loggedInUser.role_name === 'ADMIN'
        ? 'dashboard'
        : loggedInUser.role_name === 'EMPLOYEE'
        ? 'jobs'
        : viewMode === 'custom_rfq'
        ? 'rfq'
        : 'overview';
    setRequestedPortalTab({ tab: defTab, ts: Date.now() });
    setViewMode('portal');
    pushRouteState('portal', null, defTab, true, loggedInUser);
    window.scrollTo({ top: 0, behavior: 'auto' });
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
    if (skipPortalFetchRef.current) {
      skipPortalFetchRef.current = false;
      return;
    }
    if (viewMode !== 'portal') {
      loadNotifications(user);
    }
  }, [user, refreshTrigger, viewMode, loadNotifications]);

  const handleMarkOneNotifRead = async (notifId) => {
    if (!user || !notifId) return;
    setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n)));
    try {
      await apiFetch(`/api/billing/notifications/${notifId}/read`, { method: 'POST' });
    } catch {
      // Ignore
    }
  };

  const handleMarkNotifsRead = async () => {
    if (!user) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await apiFetch('/api/billing/notifications/read-all', { method: 'POST' });
    } catch {
      // Ignore
    }
  };

  const handleClearNotifs = async () => {
    if (!user) return;
    setNotifications([]);
    try {
      await apiFetch('/api/billing/notifications/clear', { method: 'DELETE' });
    } catch {
      // Ignore
    }
  };

  const handleJumpToNotification = (notif) => {
    if (!user) return;
    const role = user.role_name;
    let targetTab = notif?.link_tab || (role === 'ADMIN' ? 'dashboard' : role === 'EMPLOYEE' ? 'jobs' : 'overview');
    if (role === 'ADMIN') {
      if (targetTab === 'orders') targetTab = 'production';
      if (targetTab === 'overview') targetTab = 'dashboard';
    } else if (role === 'CUSTOMER') {
      if (targetTab === 'quotations') targetTab = 'quotes';
      if (targetTab === 'production') targetTab = 'orders';
    }
    setSelectedProduct(null);
    setPendingRouteProductId(null);
    setRequestedPortalTab({ tab: targetTab, ts: Date.now() });
    setViewMode('portal');
    pushRouteState('portal', null, targetTab, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    clearTabAuth();
    setInitialBootstrap(null);
    setUser(null);
    setNotifications([]);
    setActiveInquiryCount(0);
    setPendingPatternInquiry(null);
    setSelectedProduct(null);
    setMobileSidebarOpen(false);
    setPublicCategory('ALL');
    setViewMode('home');
    pushRouteState('home', null, null, false, null);
    notifyToast('Signed out successfully', 'info');
  };

  const handleLogoGoHome = () => {
    setMobileSidebarOpen(false);
    setInitialBootstrap(null);
    setSelectedProduct(null);
    setPendingRouteProductId(null);
    setSearchTerm('');
    setPublicCategory('ALL');
    setViewMode('home');
    pushRouteState('home', null, null, false);
    loadPublicCatalogue();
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
    setInitialBootstrap(null);
    if (nextView === 'custom_rfq') {
      handleRequestCustomRfq(null);
      return;
    }
    setSelectedProduct(null);
    setPendingRouteProductId(null);
    setViewMode(nextView);
    setScrollSeq((s) => s + 1);
    pushRouteState(nextView, null, null, false);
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
    setPendingRouteProductId(null);
    setViewMode('all_products');
    setScrollSeq((s) => s + 1);
    pushRouteState('all_products', null, null, false);
  };

  const handleNavigatePortalTab = (tabKey) => {
    setRequestedPortalTab({
      tab: tabKey,
      subTab: tabKey === 'audit' ? 'profile' : null,
      focusId: tabKey === 'audit' ? 'admin-personal-profile' : null,
      ts: Date.now(),
    });
    setViewMode('portal');
    pushRouteState('portal', null, tabKey, false);
  };

  const handleSearchSubmit = () => {
    setSelectedProduct(null);
    setPendingRouteProductId(null);
    setViewMode('all_products');
    setScrollSeq((s) => s + 1);
    pushRouteState('all_products', null, null, false);
  };

  const handleOpenProductDetail = (prod) => {
    setSelectedProduct(prod);
    setPendingRouteProductId(prod.id);
    setViewMode('product');
    pushRouteState('product', prod.id, null, false);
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

  const handleUserProfileUpdated = useCallback((updatedPayload) => {
    if (!updatedPayload) return;
    const nextUser =
      updatedPayload.user ||
      (() => {
        const { access_token, token_type, message, user: _nested, ...rest } = updatedPayload;
        return rest;
      })();
    const nextToken = updatedPayload.access_token || getTabAuth().token;
    if (nextToken && nextUser) setTabAuth(nextToken, nextUser);
    if (nextUser) setUser(nextUser);
  }, []);

  const syncedSelectedProduct = useMemo(() => {
    if (!selectedProduct) return null;
    return products.find((p) => p.id === selectedProduct.id) || selectedProduct;
  }, [products, selectedProduct]);

  return (
    <div className="min-vh-100 d-flex flex-column" style={{ backgroundColor: '#F8FAFC' }}>
      <Navbar
        user={user}
        companyInfo={companyInfo}
        customLogoUrl={logoUrl}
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
        onMarkOneNotifRead={handleMarkOneNotifRead}
        onMarkNotifsRead={handleMarkNotifsRead}
        onClearNotifs={handleClearNotifs}
        onJumpToNotification={handleJumpToNotification}
        onOpenAuth={(defaultRole = 'CUSTOMER') =>
          setAuthModal({ open: true, tab: 'login', defaultRole })
        }
        onLogout={handleLogout}
      />

      {!(viewMode === 'portal' && user) && (
        <Sidebar
          mode="drawer"
          user={user}
          companyInfo={companyInfo}
          customLogoUrl={logoUrl}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onGoPublicHome={handleLogoGoHome}
          onGoDashboard={() => {
            setViewMode('portal');
            pushRouteState('portal', null, null, false);
          }}
          onOpenAuth={(defaultRole = 'CUSTOMER') =>
            setAuthModal({ open: true, tab: 'login', defaultRole })
          }
          onLogout={handleLogout}
          categories={categories}
          activeCategory={publicCategory}
          onSelectPublicCategory={handleSelectPublicCategory}
          onNavigateSection={(secKey) => {
            setSelectedProduct(null);
            setPendingRouteProductId(null);
            setViewMode(secKey);
            setScrollSeq((s) => s + 1);
            pushRouteState(secKey, null, null, false);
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
        {viewMode === 'admin_login' ? (
          <AdminLoginPage
            currentUser={user}
            companyInfo={companyInfo}
            customLogoUrl={logoUrl}
            onLoginSuccess={handleAuthSuccess}
            onBackHome={handleLogoGoHome}
            onLogout={handleLogout}
          />
        ) : viewMode === 'portal' && user ? (
          user.role_name === 'ADMIN' ? (
            <AdminPortal
              user={user}
              customLogoUrl={logoUrl}
              initialBootstrap={initialBootstrap}
              onConsumeBootstrap={() => setInitialBootstrap(null)}
              refreshTrigger={refreshTrigger}
              requestedTab={requestedPortalTab}
              onTabChange={(nextTab) => pushRouteState('portal', null, nextTab, false)}
              onNotificationsSync={setNotifications}
              onCompanyUpdated={(nextCo) => setCompanyInfo(nextCo)}
              onCatalogueSynced={handlePublicDataSynced}
              onUserUpdated={handleUserProfileUpdated}
              sidebarCollapsed={sidebarCollapsed}
              mobileSidebarOpen={mobileSidebarOpen}
              onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
              onGoPublicHome={handleLogoGoHome}
              onLogout={handleLogout}
            />
          ) : user.role_name === 'EMPLOYEE' ? (
            <EmployeePortal
              user={user}
              companyInfo={companyInfo}
              initialBootstrap={initialBootstrap}
              onConsumeBootstrap={() => setInitialBootstrap(null)}
              refreshTrigger={refreshTrigger}
              requestedTab={requestedPortalTab}
              onTabChange={(nextTab) => pushRouteState('portal', null, nextTab, false)}
              onNotificationsSync={setNotifications}
              onUserUpdated={handleUserProfileUpdated}
              sidebarCollapsed={sidebarCollapsed}
              mobileSidebarOpen={mobileSidebarOpen}
              onCloseMobileSidebar={() => setMobileSidebarOpen(false)}
              onGoPublicHome={handleLogoGoHome}
              onLogout={handleLogout}
            />
          ) : (
            <CustomerPortal
              user={user}
              companyInfo={companyInfo}
              initialBootstrap={initialBootstrap}
              onConsumeBootstrap={() => setInitialBootstrap(null)}
              refreshTrigger={refreshTrigger}
              prefilledProduct={prefilledRfqProduct}
              onClearPrefill={() => setPrefilledRfqProduct(null)}
              requestedTab={requestedPortalTab}
              onTabChange={(nextTab) => pushRouteState('portal', null, nextTab, false)}
              onNotificationsSync={setNotifications}
              onBadgeCountSync={setActiveInquiryCount}
              onUserUpdated={handleUserProfileUpdated}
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
            refreshTrigger={refreshTrigger + publicSyncSeq}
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
          companyInfo={companyInfo}
          customLogoUrl={logoUrl}
          initialRole={authModal.defaultRole}
          onClose={() => setAuthModal({ open: false, tab: 'login', defaultRole: 'CUSTOMER' })}
          onLoginSuccess={handleAuthSuccess}
        />
      )}
    </div>
  );
}
