import React, { useEffect, useRef, useState } from 'react';
import { KPC_BRAND, formatINR } from './constants';
import { apiFetch, clearTabAuth, getTabAuth } from './services/api';
import { realtimeBus } from './services/realtime';
import Navbar from './components/Navbar';
import AuthModal from './components/AuthModal';
import VisitorPortal from './components/VisitorPortal';
import ProductDetailPage from './components/ProductDetailPage';
import CheckoutView from './components/CheckoutView';
import CustomerPortal from './components/CustomerPortal';
import EmployeePortal from './components/EmployeePortal';
import AdminPortal from './components/AdminPortal';

const CART_STORAGE_KEY = 'kpc_cart_v1';

function loadSavedCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [user, setUser] = useState(() => getTabAuth().user);
  const [activeView, setActiveView] = useState(() => (getTabAuth().user ? 'portal' : 'home'));
  const [scrollSeq, setScrollSeq] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedProductId, setSelectedProductId] = useState(null);
  const [selectedProductSnapshot, setSelectedProductSnapshot] = useState(null);

  const [cart, setCart] = useState(loadSavedCart);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [checkoutItems, setCheckoutItems] = useState([]);
  const [checkoutFromCart, setCheckoutFromCart] = useState(false);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authInitialRole, setAuthInitialRole] = useState('CUSTOMER');
  const [authNotice, setAuthNotice] = useState('');
  const [pendingAction, setPendingAction] = useState(null);

  const [notifications, setNotifications] = useState([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [actionToast, setActionToast] = useState(null);
  const [prefilledProduct, setPrefilledProduct] = useState(null);
  const [portalTabRequest, setPortalTabRequest] = useState(null);
  const [companyInfo, setCompanyInfo] = useState(null);

  const toastTimerRef = useRef(null);

  const notifyToast = (message, variant = 'success') => {
    setActionToast({ message, variant });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setActionToast(null), 3200);
  };

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage quota
    }
  }, [cart]);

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
          setActiveView('home');
        });
    }

    loadCompanyInfo();

    // Silent background data refresh — NO debug status toasts
    const unsubEvents = realtimeBus.subscribe(() => {
      setRefreshTrigger((prev) => prev + 1);
      loadNotifications();
      loadCompanyInfo();
    });

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      unsubEvents();
    };
  }, []);

  const openAuthModal = (role = 'CUSTOMER', notice = '') => {
    setAuthInitialRole(role);
    setAuthNotice(notice);
    setShowAuthModal(true);
  };

  const handleLoginSuccess = (loggedUser) => {
    setUser(loggedUser);
    loadNotifications();

    if (pendingAction) {
      const act = pendingAction;
      setPendingAction(null);
      if (loggedUser.role_name === 'CUSTOMER' || loggedUser.role_name === 'ADMIN') {
        if (act.type === 'CHECKOUT_DIRECT') {
          setCheckoutItems([act.item]);
          setCheckoutFromCart(false);
          setActiveView('checkout');
          return;
        }
        if (act.type === 'CHECKOUT_CART') {
          setCheckoutItems(cart);
          setCheckoutFromCart(true);
          setActiveView('checkout');
          return;
        }
        if (act.type === 'CUSTOM_RFQ') {
          setPrefilledProduct(act.product || null);
          setPortalTabRequest({ tab: 'rfq', seq: Date.now() });
          setActiveView('portal');
          return;
        }
      }
    }

    setActiveView('portal');
  };

  const handleLogout = () => {
    clearTabAuth();
    setUser(null);
    setNotifications([]);
    setPendingAction(null);
    setActiveView('home');
    notifyToast('Signed out cleanly', 'info');
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/billing/notifications/read-all', { method: 'POST' });
      loadNotifications();
    } catch {
      // ignore
    }
  };

  const handleOpenProductDetail = (prod) => {
    setSelectedProductId(prod.id);
    setSelectedProductSnapshot(prod);
    setActiveView('product');
  };

  const handleAddToCart = ({ product, quantity = 1, material_option, remarks = '' }) => {
    const chosenMaterial = material_option || product.material;
    setCart((prev) => {
      const idx = prev.findIndex(
        (it) =>
          it.product_id === product.id &&
          it.material === chosenMaterial &&
          (it.remarks || '') === (remarks || '')
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [
        ...prev,
        {
          product_id: product.id,
          sku: product.sku,
          name: product.name,
          image_url: product.image_url,
          material: chosenMaterial,
          tolerance_grade: product.tolerance_grade,
          lead_time_days: product.lead_time_days,
          base_price_inr: Number(product.base_price_inr),
          quantity,
          remarks,
        },
      ];
    });
    notifyToast('Added to Cart', 'success');
  };

  const handleBuyNow = ({ product, quantity = 1, material_option, remarks = '' }) => {
    const directItem = {
      product_id: product.id,
      sku: product.sku,
      name: product.name,
      image_url: product.image_url,
      material: material_option || product.material,
      tolerance_grade: product.tolerance_grade,
      lead_time_days: product.lead_time_days,
      base_price_inr: Number(product.base_price_inr),
      quantity,
      remarks,
    };
    setCheckoutItems([directItem]);
    setCheckoutFromCart(false);

    if (!user) {
      setPendingAction({ type: 'CHECKOUT_DIRECT', item: directItem });
      openAuthModal('CUSTOMER', 'Sign in or create a Customer account to complete your Buy Now checkout.');
      return;
    }
    if (user.role_name === 'EMPLOYEE') {
      notifyToast('Please sign in with a Customer account to place purchases.', 'warning');
      return;
    }
    setActiveView('checkout');
  };

  const handleProceedCartCheckout = () => {
    if (cart.length === 0) return;
    setCartDrawerOpen(false);
    setCheckoutItems(cart);
    setCheckoutFromCart(true);

    if (!user) {
      setPendingAction({ type: 'CHECKOUT_CART' });
      openAuthModal('CUSTOMER', 'Sign in or create a Customer account to complete your order.');
      return;
    }
    if (user.role_name === 'EMPLOYEE') {
      notifyToast('Workshop staff accounts cannot place buyer orders.', 'warning');
      return;
    }
    setActiveView('checkout');
  };

  const handleRequestCustomRFQ = (prod = null) => {
    if (!user) {
      setPendingAction({ type: 'CUSTOM_RFQ', product: prod });
      openAuthModal('CUSTOMER', 'Sign in or register as a B2B Customer to upload CAD drawings & request a quotation.');
      return;
    }
    setPrefilledProduct(prod);
    setPortalTabRequest({ tab: 'rfq', seq: Date.now() });
    setActiveView('portal');
  };

  const cartCount = cart.reduce((sum, it) => sum + Number(it.quantity || 1), 0);
  const cartSubtotal = cart.reduce((sum, it) => sum + Number(it.base_price_inr || 0) * Number(it.quantity || 1), 0);

  const renderPortal = () => {
    if (!user) return null;
    if (user.role_name === 'ADMIN') {
      return <AdminPortal user={user} refreshTrigger={refreshTrigger} requestedTab={portalTabRequest} />;
    }
    if (user.role_name === 'EMPLOYEE') {
      return <EmployeePortal user={user} refreshTrigger={refreshTrigger} requestedTab={portalTabRequest} />;
    }
    return (
      <CustomerPortal
        user={user}
        refreshTrigger={refreshTrigger}
        prefilledProduct={prefilledProduct}
        onClearPrefill={() => setPrefilledProduct(null)}
        requestedTab={portalTabRequest}
      />
    );
  };

  return (
    <div className="min-vh-100 d-flex flex-column">
      <Navbar
        user={user}
        activeView={activeView}
        searchQuery={searchQuery}
        onSearchChange={(q) => setSearchQuery(q)}
        onSearchSubmit={(q) => {
          setSearchQuery(q);
          setActiveView('all_products');
          setScrollSeq((s) => s + 1);
        }}
        onNavigateHome={() => {
          setActiveView('home');
          setScrollSeq((s) => s + 1);
        }}
        onNavigateAllProducts={() => {
          setActiveView('all_products');
          setScrollSeq((s) => s + 1);
        }}
        onNavigateCustomRFQ={() => handleRequestCustomRFQ(null)}
        onNavigateGallery={() => {
          setActiveView('gallery');
          setScrollSeq((s) => s + 1);
        }}
        onNavigatePortalTab={(tabKey) => {
          setPortalTabRequest({ tab: tabKey, seq: Date.now() });
          setActiveView('portal');
        }}
        cartCount={cartCount}
        onOpenCart={() => setCartDrawerOpen(true)}
        notifications={notifications}
        onMarkAllRead={handleMarkAllRead}
        onOpenAuth={(role) => openAuthModal(role || 'CUSTOMER', '')}
        onLogout={handleLogout}
        customLogoUrl={companyInfo?.logo_url}
      />

      {actionToast && (
        <div
          className={`position-fixed end-0 me-3 p-3 rounded shadow-lg text-white border no-print ${
            actionToast.variant === 'warning'
              ? 'bg-warning text-dark border-warning'
              : actionToast.variant === 'danger'
              ? 'bg-danger border-danger'
              : 'bg-kpc-slate border-info'
          }`}
          style={{ top: '76px', zIndex: 1055, minWidth: '250px', maxWidth: '340px' }}
          role="status"
        >
          <div className="d-flex justify-content-between align-items-center gap-2">
            <span className="small fw-semibold">
              <i className="bi bi-check-circle-fill me-2 text-kpc-amber"></i>
              {actionToast.message}
            </span>
            <button
              type="button"
              className="btn-close btn-close-white btn-sm"
              aria-label="Close notification"
              onClick={() => setActionToast(null)}
            ></button>
          </div>
        </div>
      )}

      <main className="flex-grow-1">
        {activeView === 'portal' && user ? (
          renderPortal()
        ) : activeView === 'product' && selectedProductId ? (
          <ProductDetailPage
            productId={selectedProductId}
            initialProduct={selectedProductSnapshot}
            user={user}
            refreshTrigger={refreshTrigger}
            onBack={() => {
              setActiveView('all_products');
              setScrollSeq((s) => s + 1);
            }}
            onBuyNow={handleBuyNow}
            onAddToCart={handleAddToCart}
            onRequestCustomQuote={(prod) => handleRequestCustomRFQ(prod)}
            onOpenAuth={openAuthModal}
            notifyToast={notifyToast}
          />
        ) : activeView === 'checkout' ? (
          <CheckoutView
            user={user}
            items={checkoutItems}
            fromCart={checkoutFromCart}
            onUpdateQty={(idx, delta) => {
              setCheckoutItems((prev) =>
                prev.map((it, i) =>
                  i === idx ? { ...it, quantity: Math.max(1, Number(it.quantity || 1) + delta) } : it
                )
              );
              if (checkoutFromCart) {
                setCart((prev) =>
                  prev.map((it, i) =>
                    i === idx ? { ...it, quantity: Math.max(1, Number(it.quantity || 1) + delta) } : it
                  )
                );
              }
            }}
            onRemoveItem={(idx) => {
              setCheckoutItems((prev) => prev.filter((_, i) => i !== idx));
              if (checkoutFromCart) {
                setCart((prev) => prev.filter((_, i) => i !== idx));
              }
            }}
            onBack={() => {
              setActiveView('all_products');
              setScrollSeq((s) => s + 1);
            }}
            onOrderSuccess={(_ord, usedCart) => {
              if (usedCart) {
                setCart([]);
              }
              setRefreshTrigger((prev) => prev + 1);
            }}
            onGoToOrders={() => {
              setPortalTabRequest({ tab: 'orders', seq: Date.now() });
              setActiveView('portal');
            }}
            onOpenAuth={openAuthModal}
            notifyToast={notifyToast}
          />
        ) : (
          <VisitorPortal
            user={user}
            companyInfo={companyInfo}
            refreshTrigger={refreshTrigger}
            externalSearch={searchQuery}
            storeSection={activeView}
            scrollSeq={scrollSeq}
            onOpenAuth={() => openAuthModal('CUSTOMER', '')}
            onGoToPortal={() => setActiveView('portal')}
            onRequestCustomRFQ={(prod) => handleRequestCustomRFQ(prod)}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
          />
        )}
      </main>

      {/* Slide-over Cart Modal / Drawer */}
      {cartDrawerOpen && (
        <div
          className="modal d-block no-print"
          style={{ backgroundColor: 'rgba(11, 19, 43, 0.6)', zIndex: 1065 }}
          onClick={() => setCartDrawerOpen(false)}
        >
          <div
            className="position-fixed top-0 end-0 bottom-0 bg-white shadow-lg d-flex flex-column"
            style={{ width: '100%', maxWidth: '430px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 bg-kpc-slate text-white d-flex justify-content-between align-items-center">
              <div>
                <h5 className="mb-0 fw-bold">
                  <i className="bi bi-cart3 me-2 text-kpc-amber"></i>Your Tooling Cart ({cartCount})
                </h5>
                <small className="text-white-50">Direct Factory Order • GST Billed</small>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                onClick={() => setCartDrawerOpen(false)}
              ></button>
            </div>

            <div className="p-3 flex-grow-1 overflow-auto">
              {cart.length === 0 ? (
                <div className="text-center py-5 text-muted">
                  <i className="bi bi-cart-x fs-1 d-block mb-2"></i>
                  <div className="fw-semibold">Your cart is empty</div>
                  <div className="small mt-1">Browse standard &amp; CNC foundry patterns to add items.</div>
                </div>
              ) : (
                <div className="d-grid gap-3">
                  {cart.map((it, idx) => (
                    <div key={`${it.product_id}-${idx}`} className="p-2 border rounded bg-light d-flex gap-2 align-items-center">
                      <img
                        src={it.image_url}
                        alt={it.name}
                        className="rounded border bg-white"
                        style={{ width: '64px', height: '52px', objectFit: 'cover' }}
                      />
                      <div className="flex-grow-1">
                        <div className="fw-bold small text-kpc-slate">{it.name}</div>
                        <div className="text-muted" style={{ fontSize: '0.73rem' }}>{it.material}</div>
                        <div className="font-mono small text-kpc-cobalt fw-semibold">
                          {formatINR(it.base_price_inr)} × {it.quantity}
                        </div>
                      </div>
                      <div className="d-flex flex-column align-items-end gap-1">
                        <div className="btn-group btn-group-sm">
                          <button
                            type="button"
                            className="btn btn-outline-secondary py-0 px-2"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x
                                )
                              )
                            }
                          >
                            −
                          </button>
                          <span className="btn btn-light border py-0 px-2 font-mono">{it.quantity}</span>
                          <button
                            type="button"
                            className="btn btn-outline-secondary py-0 px-2"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, quantity: x.quantity + 1 } : x))
                              )
                            }
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="btn btn-link btn-sm text-danger p-0 text-decoration-none"
                          style={{ fontSize: '0.72rem' }}
                          onClick={() => {
                            setCart((prev) => prev.filter((_, i) => i !== idx));
                            notifyToast('Removed from Cart', 'info');
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-3 border-top bg-light">
                <div className="d-flex justify-content-between small mb-1">
                  <span className="text-muted">Subtotal (Ex-Works):</span>
                  <strong className="font-mono">{formatINR(cartSubtotal)}</strong>
                </div>
                <div className="d-flex justify-content-between small mb-3">
                  <span className="text-muted">Est. Total (incl. 18% GST):</span>
                  <strong className="font-mono text-kpc-slate">{formatINR(Math.round(cartSubtotal * 1.18))}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-kpc-amber w-100 fw-bold py-2"
                  onClick={handleProceedCartCheckout}
                >
                  <i className="bi bi-lightning-charge-fill me-1"></i>Proceed to Checkout
                </button>
              </div>
            )}
          </div>
        </div>
      )}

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
        onClose={() => {
          setShowAuthModal(false);
          setAuthNotice('');
        }}
        onLoginSuccess={handleLoginSuccess}
        initialRole={authInitialRole}
        authNotice={authNotice}
      />
    </div>
  );
}
