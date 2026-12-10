import React, { useEffect, useRef, useState } from 'react';
import { KPC_BRAND, formatINR } from '../constants';
import { apiFetch } from '../services/api';
import {
  findFirstFieldError,
  sanitizeMobileDigits,
  validateEmailFormat,
  validateIndianPhone,
  validateMinLength,
} from '../utils/validators';
import FieldErrorBubble from './FieldErrorBubble';

const PORTFOLIO_FILTERS = ['All', 'Wooden Tooling', 'Metallic CNC', 'Core Boxes', 'Quality Inspection'];
const DEFAULT_MAPS_URL =
  'https://www.google.com/maps/search/?api=1&query=L%2F564+G.I.D.C.+Estate+Odhav+Ahmedabad+382415';

function ProductCardImageCarousel({ product }) {
  const rawPhotos =
    product.images && product.images.length > 0
      ? product.images
      : [{ id: 'primary', image_url: product.image_url, alt_text: product.name }];
  const photos = rawPhotos.slice(0, 5);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setIdx(0);
  }, [product.id, photos.length]);

  useEffect(() => {
    if (photos.length <= 1 || paused) return undefined;
    const t = setInterval(() => {
      setIdx((i) => (i + 1) % photos.length);
    }, 4500);
    return () => clearInterval(t);
  }, [photos.length, paused]);

  const safeIdx = idx < photos.length ? idx : 0;

  return (
    <div
      className="position-relative overflow-hidden"
      style={{ aspectRatio: '16 / 10' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <img
        src={photos[safeIdx].image_url}
        alt={photos[safeIdx].alt_text || product.name}
        className="w-100 h-100 border-bottom kpc-showcase-img"
        style={{ objectFit: 'cover', background: '#F1F5F9' }}
      />
      {photos.length > 1 && (
        <>
          <button
            type="button"
            className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 start-0 translate-middle-y ms-2 rounded-circle p-0 d-flex align-items-center justify-content-center"
            style={{ width: '26px', height: '26px', zIndex: 2 }}
            aria-label="Previous photo"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i - 1 + photos.length) % photos.length);
            }}
          >
            &lsaquo;
          </button>
          <button
            type="button"
            className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 end-0 translate-middle-y me-2 rounded-circle p-0 d-flex align-items-center justify-content-center"
            style={{ width: '26px', height: '26px', zIndex: 2 }}
            aria-label="Next photo"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i + 1) % photos.length);
            }}
          >
            &rsaquo;
          </button>
          <div
            className="position-absolute bottom-0 start-50 translate-middle-x mb-2 d-flex align-items-center gap-1 bg-dark bg-opacity-65 rounded-pill px-2 py-1"
            onClick={(e) => e.stopPropagation()}
          >
            {photos.map((ph, dotIdx) => (
              <button
                key={ph.id || dotIdx}
                type="button"
                aria-label={`Photo ${dotIdx + 1}`}
                onClick={() => setIdx(dotIdx)}
                style={{
                  width: dotIdx === safeIdx ? '14px' : '6px',
                  height: '6px',
                  borderRadius: '999px',
                  border: 0,
                  padding: 0,
                  backgroundColor: dotIdx === safeIdx ? '#F59E0B' : 'rgba(255,255,255,0.65)',
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function HorizontalMediaSlider({
  items,
  renderCard,
  testId = 'media-slider',
  intervalMs = 5000,
  maxDots = 5,
  prevLabel = 'Previous slide',
  nextLabel = 'Next slide',
}) {
  const activeItems = items || [];
  const [startIdx, setStartIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setStartIdx((prev) => (activeItems.length > 0 && prev < activeItems.length ? prev : 0));
  }, [activeItems.length]);

  useEffect(() => {
    if (activeItems.length <= 3 || paused) return undefined;
    const t = setInterval(() => {
      setStartIdx((i) => (i + 1) % activeItems.length);
    }, intervalMs);
    return () => clearInterval(t);
  }, [activeItems.length, paused, intervalMs]);

  if (activeItems.length <= 3) {
    return (
      <div className="row g-4" data-testid={testId}>
        {activeItems.map((item, idx) => renderCard(item, idx))}
      </div>
    );
  }

  const safeStartIdx = startIdx < activeItems.length ? startIdx : 0;
  const visibleItems = [0, 1, 2].map((offset) => {
    const actualIdx = (safeStartIdx + offset) % activeItems.length;
    return { item: activeItems[actualIdx], actualIdx };
  });

  const dotCount = Math.min(activeItems.length, maxDots);
  const dotTargets = Array.from({ length: dotCount }, (_, d) =>
    activeItems.length <= maxDots
      ? d
      : Math.round((d * (activeItems.length - 1)) / Math.max(1, dotCount - 1))
  );
  const activeDotIdx =
    activeItems.length <= maxDots
      ? safeStartIdx
      : Math.round((safeStartIdx * (dotCount - 1)) / Math.max(1, activeItems.length - 1));

  return (
    <div
      data-testid={testId}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="row g-4">{visibleItems.map(({ item, actualIdx }) => renderCard(item, actualIdx))}</div>
      <div className="d-flex justify-content-between align-items-center mt-3">
        <div className="d-flex align-items-center gap-1">
          {dotTargets.map((targetIdx, d) => (
            <button
              key={`dot-${d}`}
              type="button"
              aria-label={`Slide ${d + 1}`}
              onClick={() => setStartIdx(targetIdx)}
              style={{
                width: d === activeDotIdx ? '20px' : '8px',
                height: '8px',
                borderRadius: '999px',
                border: 0,
                padding: 0,
                backgroundColor: d === activeDotIdx ? '#0284C7' : '#CBD5E1',
                transition: 'all 0.2s ease',
              }}
            />
          ))}
        </div>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn btn-sm btn-outline-kpc-slate rounded-pill px-3 fw-bold"
            aria-label={prevLabel}
            onClick={() => setStartIdx((i) => (i - 1 + activeItems.length) % activeItems.length)}
          >
            &lsaquo;
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-kpc-slate rounded-pill px-3 fw-bold"
            aria-label={nextLabel}
            onClick={() => setStartIdx((i) => (i + 1) % activeItems.length)}
          >
            &rsaquo;
          </button>
        </div>
      </div>
    </div>
  );
}

export default function VisitorPortal({
  user,
  companyInfo,
  initialCategories = null,
  initialProducts = null,
  initialMediaAssets = null,
  refreshTrigger,
  externalSearch = '',
  externalCategory = '',
  storeSection = 'home',
  scrollSeq = 0,
  onOpenAuth,
  onRequestCustomRFQ,
  onOpenProductDetail,
  onNavigateView,
}) {
  const hasPreloaded = Array.isArray(initialProducts) && initialProducts.length > 0;
  const [categories, setCategories] = useState(initialCategories || []);
  const [products, setProducts] = useState(initialProducts || []);
  const [mediaAssets, setMediaAssets] = useState(initialMediaAssets || []);
  const [portfolioFilter, setPortfolioFilter] = useState('All');
  const [search, setSearch] = useState(externalSearch || '');
  const [selectedCat, setSelectedCat] = useState('');
  const [galleryLightbox, setGalleryLightbox] = useState(null);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const [inquiry, setInquiry] = useState({
    name: '',
    email: '',
    phone: '',
    subject: '',
    message: '',
  });
  const [inqStatus, setInqStatus] = useState('');
  const [inqErrors, setInqErrors] = useState({});
  const inqFormRef = useRef(null);

  const [loadingCat, setLoadingCat] = useState(!hasPreloaded);
  const [catError, setCatError] = useState(false);

  const loadCatalogue = async () => {
    if (products.length === 0) setLoadingCat(true);
    setCatError(false);
    try {
      const bundle = await apiFetch('/api/catalogue/home-bundle', { cache: 'no-store' });
      setCategories(Array.isArray(bundle.categories) ? bundle.categories : []);
      setProducts(Array.isArray(bundle.products) ? bundle.products : []);
      setMediaAssets(Array.isArray(bundle.media_assets) ? bundle.media_assets : []);
    } catch {
      if (products.length === 0) setCatError(true);
    } finally {
      setLoadingCat(false);
    }
  };

  useEffect(() => {
    if (Array.isArray(initialCategories)) setCategories(initialCategories);
    if (Array.isArray(initialProducts)) {
      setProducts(initialProducts);
      setLoadingCat(false);
      setCatError(false);
    }
    if (Array.isArray(initialMediaAssets)) setMediaAssets(initialMediaAssets);
  }, [initialCategories, initialProducts, initialMediaAssets]);

  useEffect(() => {
    if (!hasPreloaded) {
      loadCatalogue();
    }
  }, [hasPreloaded]);

  useEffect(() => {
    setSearch(externalSearch || '');
  }, [externalSearch]);

  useEffect(() => {
    if (externalCategory === 'ALL') {
      setSelectedCat('');
    } else if (externalCategory) {
      const matched = categories.find(
        (c) => String(c.id) === String(externalCategory) || c.name.toLowerCase() === String(externalCategory).toLowerCase()
      );
      setSelectedCat(matched ? String(matched.id) : String(externalCategory));
    }
  }, [externalCategory, categories]);

  useEffect(() => {
    if (!scrollSeq) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [storeSection, scrollSeq]);

  const filteredProducts = products.filter((p) => {
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.material.toLowerCase().includes(q) ||
      p.pattern_type.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q);
    const matchesCat = !selectedCat || String(p.category_id) === String(selectedCat);
    return matchesSearch && matchesCat;
  });

  const heroSlides = mediaAssets.filter(
    (m) => m.section_key === 'HERO_BANNER' && m.is_active !== false
  );
  const heroAsset = heroSlides.length > 0 ? heroSlides[heroIdx % heroSlides.length] : null;
  const infraItems = mediaAssets.filter(
    (m) => m.section_key === 'INFRASTRUCTURE' && m.is_active !== false
  );
  const portfolioItems = mediaAssets.filter(
    (m) => m.section_key === 'PORTFOLIO_GALLERY' && m.is_active !== false
  );
  const portfolioFilters = (() => {
    const merged = [...PORTFOLIO_FILTERS];
    portfolioItems.forEach((item) => {
      const tag = (item.category_tag || '').trim();
      if (tag && !merged.some((f) => f.toLowerCase() === tag.toLowerCase())) {
        merged.push(tag);
      }
    });
    return merged;
  })();
  const filteredPortfolio =
    portfolioFilter === 'All'
      ? portfolioItems
      : portfolioItems.filter((item) => (item.category_tag || '').toLowerCase() === portfolioFilter.toLowerCase());

  useEffect(() => {
    if (selectedCat && categories.length > 0 && !categories.some((c) => String(c.id) === String(selectedCat))) {
      setSelectedCat('');
    }
  }, [categories, selectedCat]);

  useEffect(() => {
    if (portfolioFilter !== 'All' && !portfolioFilters.some((f) => f.toLowerCase() === portfolioFilter.toLowerCase())) {
      setPortfolioFilter('All');
    }
  }, [portfolioFilters, portfolioFilter]);

  useEffect(() => {
    setHeroIdx((prev) => (heroSlides.length > 0 && prev < heroSlides.length ? prev : 0));
  }, [heroSlides.length]);

  useEffect(() => {
    if (heroSlides.length <= 1 || heroPaused) return undefined;
    const t = setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroSlides.length);
    }, 4500);
    return () => clearInterval(t);
  }, [heroSlides.length, heroPaused]);

  const showIndicativePrice = companyInfo?.catalogue_price_mode === 'INDICATIVE_REF';
  const resolvedHeroBannerUrl = heroAsset?.image_url || companyInfo?.banner_url || '/images/workshop-hero.jpg';

  const handleInquirySubmit = async (e) => {
    e.preventDefault();
    setInqStatus('');
    const firstErr = findFirstFieldError(
      [
        { field: 'name', error: validateMinLength(inquiry.name, 2, 'Your Name / Company') },
        { field: 'email', error: validateEmailFormat(inquiry.email, true, 'Business Email') },
        { field: 'phone', error: validateIndianPhone(inquiry.phone, false, 'Mobile Number') },
        { field: 'subject', error: validateMinLength(inquiry.subject, 2, 'Subject') },
        { field: 'message', error: validateMinLength(inquiry.message, 5, 'Inquiry Details') },
      ],
      inqFormRef
    );
    if (firstErr) {
      setInqErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setInqErrors({});
    try {
      const createdInq = await apiFetch('/api/billing/inquiries', {
        method: 'POST',
        body: JSON.stringify({
          ...inquiry,
          name: inquiry.name.trim(),
          email: inquiry.email.trim().toLowerCase(),
          phone: sanitizeMobileDigits(inquiry.phone),
          subject: inquiry.subject.trim(),
          message: inquiry.message.trim(),
        }),
      });
      realtimeBus.publishLocal('INQUIRY_CREATED', createdInq);
      setInqStatus('Inquiry submitted! Our Odhav engineering desk will respond shortly.');
      setInquiry({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) {
      setInqStatus(`Error: ${err.message}`);
    }
  };

  const activeGalleryItem = galleryLightbox ? galleryLightbox.items[galleryLightbox.idx] : null;
  const activeView = storeSection === 'gallery' ? 'portfolio' : storeSection || 'home';

  const capabilityCards =
    infraItems.length >= 3
      ? infraItems
      : [
          {
            id: 'cap-vmc',
            title: '5-Axis CNC & VMC Bay',
            subtitle_or_spec: '±0.05 mm billet aluminium & cast-iron machining up to 1500 mm.',
            image_url: infraItems[0]?.image_url || '/images/infra-vmc-bay.jpg',
          },
          {
            id: 'cap-teak',
            title: 'Seasoned Burma Teak & Pine Pattern Shop',
            subtitle_or_spec: 'Precision wooden split patterns, core prints & large pump volutes.',
            image_url: infraItems[1]?.image_url || '/images/portfolio-pump-impeller.jpg',
          },
          {
            id: 'cap-cmm',
            title: 'CMM Inspection & Pattern Coating',
            subtitle_or_spec: 'ISO 2768-f dimensional verification, dowel alignment & epoxy finish.',
            image_url: infraItems[2]?.image_url || '/images/infra-cmm-bay.jpg',
          },
        ];

  const renderProductCard = (p, _idx, colClass = 'col-md-6 col-lg-4') => (
    <div key={p.id} className={colClass}>
      <div
        className="kpc-card kpc-product-card h-100 d-flex flex-column overflow-hidden"
        style={{ cursor: 'pointer' }}
        onClick={() => onOpenProductDetail?.(p)}
      >
        <ProductCardImageCarousel product={p} />
        <div className="p-3 d-flex flex-column flex-grow-1">
          <div className="small text-kpc-cobalt fw-semibold mb-1">
            {p.category_name || p.pattern_type}
          </div>
          <h5 className="fw-bold text-kpc-slate mb-1">{p.name}</h5>
          <div className="small text-muted mb-3 flex-grow-1">
            {p.material} • {p.tolerance_grade} • {p.lead_time_days} Days Lead Time
          </div>
          <div className="d-flex justify-content-between align-items-center pt-2 border-top mb-3">
            {showIndicativePrice ? (
              <span className="fw-bold text-kpc-slate font-mono small">
                From {formatINR(p.base_price_inr)} + GST
              </span>
            ) : (
              <span className="fw-semibold text-kpc-slate small">Price on Drawing &amp; Size</span>
            )}
            <span className="small text-muted font-mono">{p.sku}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-kpc-amber fw-semibold w-100"
            onClick={(e) => {
              e.stopPropagation();
              onOpenProductDetail?.(p);
            }}
          >
            View Details &amp; Configure &rarr;
          </button>
        </div>
      </div>
    </div>
  );

  const renderProductGridSection = (showSearchInput = false) => (
    <section id="catalogue" className="container py-5 kpc-section-anchor">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h2 className="fw-bold text-kpc-slate mb-1">Pattern Solutions</h2>
          <p className="text-muted small mb-0">
            Select any tooling configuration to inspect geometry, choose material, and request an official GST quote.
          </p>
        </div>
        {showSearchInput ? (
          <div style={{ minWidth: '280px' }}>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="Filter patterns by name, SKU, alloy..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : (
          products.length > 3 && (
            <button
              type="button"
              className="btn btn-sm btn-outline-kpc-cobalt fw-semibold"
              onClick={() => onNavigateView?.('all_products')}
            >
              View All Patterns ({products.length}) &rarr;
            </button>
          )
        )}
      </div>

      {/* Single-Row Category Filter Pills */}
      <div className="d-flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          className={`btn btn-sm rounded-pill px-3 ${!selectedCat ? 'btn-kpc-cobalt' : 'btn-outline-kpc-slate'}`}
          onClick={() => setSelectedCat('')}
        >
          All
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`btn btn-sm rounded-pill px-3 ${
              String(selectedCat) === String(c.id) ? 'btn-kpc-cobalt' : 'btn-outline-kpc-slate'
            }`}
            onClick={() => setSelectedCat(String(c.id))}
          >
            {c.name}
          </button>
        ))}
      </div>

      {catError ? (
        <div className="kpc-card p-4 text-center">
          <p className="small text-muted mb-2">Unable to reach the pattern catalogue service right now.</p>
          <button className="btn btn-sm btn-kpc-cobalt" onClick={loadCatalogue}>
            <i className="bi bi-arrow-clockwise me-1"></i>Reconnect Catalogue
          </button>
        </div>
      ) : loadingCat && filteredProducts.length === 0 ? (
        <div className="kpc-card p-4 text-center text-muted small">Loading foundry pattern catalogue...</div>
      ) : filteredProducts.length === 0 ? (
        <div className="kpc-card p-5 text-center">
          <h5 className="fw-bold text-kpc-slate">
            {products.length === 0 ? 'Custom Tooling Manufactured to Your CAD' : 'No Matching Patterns Found'}
          </h5>
          <p className="small text-muted mb-3">
            {products.length === 0
              ? 'Upload your .STEP, .IGES, .STL, .DWG or PDF blueprint to receive an engineering quotation.'
              : 'Clear active search or category filters to view all available patterns.'}
          </p>
          {products.length > 0 ? (
            <div className="d-flex flex-wrap justify-content-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-kpc-slate"
                onClick={() => {
                  setSearch('');
                  setSelectedCat('');
                }}
              >
                Reset Filters
              </button>
              <button
                type="button"
                className="btn btn-sm btn-kpc-amber fw-semibold"
                onClick={() => onRequestCustomRFQ && onRequestCustomRFQ()}
              >
                <i className="bi bi-file-earmark-arrow-up me-1"></i>
                Can&apos;t find this standard pattern? Upload Custom CAD Drawing &rarr;
              </button>
            </div>
          ) : (
            <button
              className="btn btn-sm btn-kpc-cobalt"
              onClick={() => (user ? onRequestCustomRFQ?.() : onOpenAuth?.())}
            >
              Upload Custom CAD Drawing
            </button>
          )}
        </div>
      ) : showSearchInput ? (
        <div className="row g-4">
          {filteredProducts.map((p, idx) => renderProductCard(p, idx))}
        </div>
      ) : (
        <HorizontalMediaSlider
          items={filteredProducts}
          maxDots={5}
          intervalMs={5000}
          testId="products-carousel"
          prevLabel="Previous patterns"
          nextLabel="Next patterns"
          renderCard={(p, idx) => renderProductCard(p, idx, 'col-md-6 col-lg-4')}
        />
      )}
    </section>
  );

  const renderIndustrialFooter = () => {
    const brandName = companyInfo?.name || KPC_BRAND.name;
    const brandAddress = companyInfo?.address || KPC_BRAND.address;
    const brandLandline = companyInfo?.phone_landline || KPC_BRAND.phoneLandline;
    const brandMobile = companyInfo?.phone_mobile || KPC_BRAND.phoneMobile;
    const brandGstin = companyInfo?.gstin || KPC_BRAND.gstin;
    const brandStateCode = companyInfo?.state_code || KPC_BRAND.stateCode;
    const brandHsn = companyInfo?.hsn_code || '8480';
    const mapsUrl = companyInfo?.maps_url || DEFAULT_MAPS_URL;
    return (
    <footer className="kpc-footer mt-auto py-5" style={{ backgroundColor: '#0B132B', color: '#E2E8F0' }}>
      <div className="container">
        <div className="row g-4 align-items-start">
          <div className="col-lg-5">
            <h5 className="fw-bold text-white mb-2">{brandName}</h5>
            <p className="small text-white-50 mb-2">{brandAddress}</p>
            <div className="small font-mono text-white-75 mb-1">
              Phone: {brandLandline} | {brandMobile}
            </div>
            <div className="small font-mono text-kpc-amber">
              GSTIN: {brandGstin} (State {brandStateCode} | HSN {brandHsn})
            </div>
          </div>
          <div className="col-6 col-lg-3">
            <div className="small fw-bold text-uppercase text-white-50 mb-2">Quick Navigation</div>
            <div className="d-flex flex-column gap-1 small">
              <button
                type="button"
                className="btn btn-link btn-sm text-start p-0 kpc-footer-link"
                onClick={() => onNavigateView?.('home')}
              >
                Home
              </button>
              <button
                type="button"
                className="btn btn-link btn-sm text-start p-0 kpc-footer-link"
                onClick={() => onNavigateView?.('all_products')}
              >
                Pattern Catalogue
              </button>
              <button
                type="button"
                className="btn btn-link btn-sm text-start p-0 kpc-footer-link"
                onClick={() => (user ? onRequestCustomRFQ?.() : onOpenAuth?.())}
              >
                Upload Custom CAD Drawing
              </button>
              <button
                type="button"
                className="btn btn-link btn-sm text-start p-0 kpc-footer-link"
                onClick={() => onNavigateView?.('portfolio')}
              >
                Work Gallery
              </button>
              <button
                type="button"
                className="btn btn-link btn-sm text-start p-0 kpc-footer-link"
                onClick={() => onNavigateView?.('contact')}
              >
                Odhav G.I.D.C. Plant &amp; Contact
              </button>
            </div>
          </div>
          <div className="col-6 col-lg-4">
            <div className="small fw-bold text-uppercase text-white-50 mb-2">Visit Odhav Plant</div>
            <p className="small text-white-50 mb-3">
              Supported CAD Formats: .STEP, .IGES, .STL, .DWG, .PDF
            </p>
            <div className="d-flex flex-wrap gap-2">
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm btn-outline-light"
              >
                <i className="bi bi-geo-alt-fill me-1"></i>Google Maps Directions
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
    );
  };

  return (
    <div className="d-flex flex-column min-vh-100">
      {/* ================= HOME VIEW: STRICT 4-BLOCK CLEAN LAYOUT ================= */}
      {activeView === 'home' && (
        <>
          {/* BLOCK 1 — Clean Executive Hero */}
          <section className="kpc-hero py-5">
            <div className="container py-lg-2">
              <div className="row align-items-center g-5">
                <div className="col-lg-6">
                  <div className="font-mono small mb-2" style={{ color: '#93C5FD' }}>
                    {companyInfo?.hero_badge || `Odhav G.I.D.C., Ahmedabad • GSTIN: ${companyInfo?.gstin || KPC_BRAND.gstin}`}
                  </div>
                  <h1 className="display-5 fw-bold mb-3 text-white">
                    {companyInfo?.hero_title || 'Precision Wooden & Metallic Foundry Patterns'}
                  </h1>
                  <p className="text-white-75 mb-4" style={{ fontSize: '1.06rem', lineHeight: '1.65' }}>
                    {companyInfo?.hero_subtitle ||
                      'Custom CNC Aluminium, Cast Iron, Match Plates, Core Boxes & Seasoned Burma Teak patterns engineered to your CAD drawings.'}
                  </p>
                  <div className="d-flex flex-wrap gap-3">
                    <a href="#catalogue" className="btn btn-kpc-amber btn-lg fw-semibold px-4">
                      Explore Pattern Catalogue
                    </a>
                    <button
                      type="button"
                      className="btn btn-outline-light btn-lg px-4"
                      onClick={() => (user ? onRequestCustomRFQ?.() : onOpenAuth?.())}
                    >
                      Upload Custom CAD Drawing
                    </button>
                  </div>
                </div>
                <div className="col-lg-6">
                  <div
                    className="bg-white rounded-4 overflow-hidden shadow-lg border"
                    data-testid="hero-carousel"
                    onMouseEnter={() => setHeroPaused(true)}
                    onMouseLeave={() => setHeroPaused(false)}
                  >
                    <div className="position-relative">
                      <img
                        src={resolvedHeroBannerUrl}
                        alt={heroAsset?.title || 'Khodel Pattern Craft CNC Workshop'}
                        className="w-100"
                        style={{ height: '320px', objectFit: 'cover', display: 'block', transition: 'opacity 0.25s ease' }}
                      />
                      {heroSlides.length > 1 && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 start-0 translate-middle-y ms-2 rounded-circle p-0 d-flex align-items-center justify-content-center"
                            style={{ width: '32px', height: '32px' }}
                            aria-label="Previous Hero Slide"
                            onClick={() => setHeroIdx((i) => (i - 1 + heroSlides.length) % heroSlides.length)}
                          >
                            &lsaquo;
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 end-0 translate-middle-y me-2 rounded-circle p-0 d-flex align-items-center justify-content-center"
                            style={{ width: '32px', height: '32px' }}
                            aria-label="Next Hero Slide"
                            onClick={() => setHeroIdx((i) => (i + 1) % heroSlides.length)}
                          >
                            &rsaquo;
                          </button>
                          <div className="position-absolute bottom-0 start-50 translate-middle-x mb-2 d-flex align-items-center gap-1 bg-dark bg-opacity-65 rounded-pill px-2 py-1">
                            {(() => {
                              const safeHeroIdx = heroIdx % heroSlides.length;
                              const dotCount = Math.min(heroSlides.length, 5);
                              const activeDot =
                                heroSlides.length <= 5
                                  ? safeHeroIdx
                                  : Math.round((safeHeroIdx * (dotCount - 1)) / Math.max(1, heroSlides.length - 1));
                              return Array.from({ length: dotCount }, (_, d) => {
                                const targetIdx =
                                  heroSlides.length <= 5
                                    ? d
                                    : Math.round((d * (heroSlides.length - 1)) / Math.max(1, dotCount - 1));
                                return (
                                  <button
                                    key={`hero-dot-${d}`}
                                    type="button"
                                    aria-label={`Hero slide ${d + 1}`}
                                    onClick={() => setHeroIdx(targetIdx)}
                                    style={{
                                      width: d === activeDot ? '18px' : '7px',
                                      height: '7px',
                                      borderRadius: '999px',
                                      border: 0,
                                      padding: 0,
                                      backgroundColor:
                                        d === activeDot ? '#F59E0B' : 'rgba(255,255,255,0.6)',
                                      transition: 'all 0.2s ease',
                                    }}
                                  />
                                );
                              });
                            })()}
                          </div>
                        </>
                      )}
                    </div>
                    <div className="px-3 py-2 bg-white border-top d-flex justify-content-between align-items-center small">
                      <span className="fw-semibold text-kpc-slate text-truncate me-2">
                        {heroAsset?.title || 'Odhav G.I.D.C. Precision Machining & Wood Pattern Unit'}
                      </span>
                      <span className="text-muted font-mono flex-shrink-0">
                        {heroAsset?.subtitle_or_spec ? heroAsset.subtitle_or_spec.split('|')[0].trim() : 'ISO 2768-f · ±0.05 mm'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* BLOCK 2 — Clean Pattern Solutions Grid */}
          {renderProductGridSection(false)}

          {/* BLOCK 3 — Compact 3-Column Shop-Floor Capability Strip */}
          <section className="bg-white border-top border-bottom py-5">
            <div className="container">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
                <div>
                  <h3 className="fw-bold text-kpc-slate mb-1">Shop-Floor Capabilities</h3>
                  <p className="small text-muted mb-0">
                    CNC machining, Burma Teak pattern craftsmanship, and dimensional CMM quality control under one roof.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-cobalt fw-semibold"
                  onClick={() => onNavigateView?.('portfolio')}
                >
                  View Full Work Gallery &rarr;
                </button>
              </div>
              <HorizontalMediaSlider
                items={capabilityCards}
                maxDots={5}
                intervalMs={5200}
                testId="infra-carousel"
                prevLabel="Previous machinery"
                nextLabel="Next machinery"
                renderCard={(cap) => (
                  <div key={cap.id} className="col-md-4">
                    <div className="kpc-card h-100 overflow-hidden d-flex flex-column">
                      <div style={{ aspectRatio: '16 / 10', overflow: 'hidden' }}>
                        <img
                          src={cap.image_url}
                          alt={cap.title}
                          className="w-100 h-100 border-bottom"
                          style={{ objectFit: 'cover' }}
                        />
                      </div>
                      <div className="p-3">
                        <h6 className="fw-bold text-kpc-slate mb-1">{cap.title}</h6>
                        <p className="small text-muted mb-0">{cap.subtitle_or_spec}</p>
                      </div>
                    </div>
                  </div>
                )}
              />
            </div>
          </section>

          {/* BLOCK 4 — Completed Work Gallery Strip (5-Image Auto-Rotation) */}
          {portfolioItems.length > 0 && (
            <section className="py-5" data-testid="home-gallery-section">
              <div className="container">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
                  <div>
                    <h3 className="fw-bold text-kpc-slate mb-1">Completed Work Gallery</h3>
                    <p className="small text-muted mb-0">
                      Finished wooden foundry patterns, CNC metallic match plates, core boxes, and CMM-verified tooling.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-kpc-cobalt fw-semibold"
                    onClick={() => onNavigateView?.('portfolio')}
                  >
                    Explore Full Work Gallery ({portfolioItems.length}) &rarr;
                  </button>
                </div>
                <HorizontalMediaSlider
                  items={portfolioItems}
                  maxDots={5}
                  intervalMs={5500}
                  testId="home-portfolio-carousel"
                  prevLabel="Previous gallery work"
                  nextLabel="Next gallery work"
                  renderCard={(item, idx) => (
                    <div key={item.id} className="col-md-4">
                      <div
                        className="kpc-card kpc-product-card h-100 overflow-hidden d-flex flex-column"
                        style={{ cursor: 'zoom-in' }}
                        onClick={() => setGalleryLightbox({ items: portfolioItems, idx })}
                      >
                        <div className="position-relative overflow-hidden" style={{ aspectRatio: '16 / 10' }}>
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="w-100 h-100 kpc-showcase-img border-bottom"
                            style={{ objectFit: 'cover' }}
                          />
                          <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-cobalt font-mono">
                            {item.category_tag || 'Tooling'}
                          </span>
                        </div>
                        <div className="p-3">
                          <h6 className="fw-bold text-kpc-slate mb-1">{item.title}</h6>
                          <div className="small text-muted font-mono">{item.subtitle_or_spec}</div>
                        </div>
                      </div>
                    </div>
                  )}
                />
              </div>
            </section>
          )}

          {/* BLOCK 5 — Clean Industrial Footer */}
          {renderIndustrialFooter()}
        </>
      )}

      {/* ================= DEDICATED VIEW: ALL PATTERN SOLUTIONS ================= */}
      {activeView === 'all_products' && (
        <>
          <div className="bg-white border-bottom py-3">
            <div className="container d-flex justify-content-between align-items-center">
              <button
                type="button"
                className="btn btn-sm btn-outline-kpc-slate"
                onClick={() => onNavigateView?.('home')}
              >
                &larr; Back to Home
              </button>
              <button
                type="button"
                className="btn btn-sm btn-kpc-cobalt"
                onClick={() => (user ? onRequestCustomRFQ?.() : onOpenAuth?.())}
              >
                Upload Custom CAD Drawing
              </button>
            </div>
          </div>
          {renderProductGridSection(true)}
          {renderIndustrialFooter()}
        </>
      )}

      {/* ================= DEDICATED VIEW: WORK GALLERY / PORTFOLIO ================= */}
      {activeView === 'portfolio' && (
        <>
          <section id="portfolio" className="container py-5 flex-grow-1">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-slate mb-2"
                  onClick={() => onNavigateView?.('home')}
                >
                  &larr; Back to Home
                </button>
                <h2 className="fw-bold text-kpc-slate mb-1">Completed Tooling &amp; Work Gallery</h2>
                <p className="small text-muted mb-0">
                  Click any finished wooden pattern, CNC metallic match plate, or core box to inspect surface finish in fullscreen lightbox.
                </p>
              </div>
              <div className="d-flex flex-wrap gap-2">
                {portfolioFilters.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`btn btn-sm rounded-pill px-3 ${
                      portfolioFilter === cat ? 'btn-kpc-cobalt' : 'btn-outline-kpc-slate'
                    }`}
                    onClick={() => setPortfolioFilter(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredPortfolio.length === 0 ? (
              <div className="kpc-card p-5 text-center text-muted">
                No portfolio photos under <strong>{portfolioFilter}</strong>. Select &ldquo;All&rdquo; or upload in Admin Media Hub.
              </div>
            ) : (
              <HorizontalMediaSlider
                items={filteredPortfolio}
                maxDots={5}
                intervalMs={5500}
                testId="portfolio-carousel"
                prevLabel="Previous gallery work"
                nextLabel="Next gallery work"
                renderCard={(item, idx) => (
                  <div key={item.id} className="col-md-6 col-lg-4">
                    <div
                      className="kpc-card kpc-product-card h-100 overflow-hidden d-flex flex-column"
                      style={{ cursor: 'zoom-in' }}
                      onClick={() => setGalleryLightbox({ items: filteredPortfolio, idx })}
                    >
                      <div className="position-relative overflow-hidden" style={{ aspectRatio: '16 / 10' }}>
                        <img
                          src={item.image_url}
                          alt={item.title}
                          className="w-100 h-100 kpc-showcase-img border-bottom"
                          style={{ objectFit: 'cover' }}
                        />
                        <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-cobalt font-mono">
                          {item.category_tag || 'Tooling'}
                        </span>
                      </div>
                      <div className="p-3">
                        <h6 className="fw-bold text-kpc-slate mb-1">{item.title}</h6>
                        <div className="small text-muted font-mono">{item.subtitle_or_spec}</div>
                      </div>
                    </div>
                  </div>
                )}
              />
            )}
          </section>
          {renderIndustrialFooter()}
        </>
      )}

      {/* ================= DEDICATED VIEW: INFRASTRUCTURE & PLANT ================= */}
      {activeView === 'infrastructure' && (
        <>
          <section id="infrastructure" className="container py-5 flex-grow-1">
            <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-slate mb-2"
                  onClick={() => onNavigateView?.('home')}
                >
                  &larr; Back to Home
                </button>
                <h2 className="fw-bold text-kpc-slate mb-1">Shop-Floor Machinery &amp; Infrastructure</h2>
                <p className="small text-muted mb-0">
                  Odhav G.I.D.C. facility for wooden pattern joinery, multi-axis CNC machining, and CMM inspection.
                </p>
              </div>
              <div className="d-flex flex-wrap gap-1">
                {['.STEP', '.IGES', '.STL', '.DWG', '.PDF'].map((ext) => (
                  <span key={ext} className="badge bg-light text-kpc-slate border font-mono">
                    CAD: {ext}
                  </span>
                ))}
              </div>
            </div>
            <div className="row g-4">
              {capabilityCards.map((unit) => (
                <div key={unit.id} className="col-md-4">
                  <div className="kpc-card h-100 overflow-hidden d-flex flex-column">
                    <div style={{ aspectRatio: '16 / 10', overflow: 'hidden' }}>
                      <img
                        src={unit.image_url}
                        alt={unit.title}
                        className="w-100 h-100 border-bottom"
                        style={{ objectFit: 'cover' }}
                      />
                    </div>
                    <div className="p-3">
                      <h5 className="fw-bold text-kpc-slate mb-1">{unit.title}</h5>
                      <p className="small text-muted mb-0">{unit.subtitle_or_spec}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
          {renderIndustrialFooter()}
        </>
      )}

      {/* ================= DEDICATED VIEW: ODHAV PLANT CONTACT & INQUIRY ================= */}
      {activeView === 'contact' && (
        <>
          <section id="contact" className="container py-5 flex-grow-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-kpc-slate mb-3"
              onClick={() => onNavigateView?.('home')}
            >
              &larr; Back to Home
            </button>
            <div className="row g-4">
              <div className="col-lg-6">
                <div className="kpc-card p-4 h-100 d-flex flex-column justify-content-between">
                  <div>
                    <h4 className="fw-bold text-kpc-slate mb-3">Odhav G.I.D.C. Plant &amp; Engineering Desk</h4>
                    <p className="small text-muted">
                      <strong>{companyInfo?.name || KPC_BRAND.name}</strong> ({companyInfo?.address || KPC_BRAND.address}) manufactures precision wooden and metallic
                      foundry patterns for pumps, valves, automotive blocks, and industrial gearboxes across India.
                    </p>
                    <div className="small font-mono mb-3">
                      <div>Phone: {companyInfo?.phone_landline || KPC_BRAND.phoneLandline} | {companyInfo?.phone_mobile || KPC_BRAND.phoneMobile}</div>
                      <div>GSTIN: {companyInfo?.gstin || KPC_BRAND.gstin} (State {companyInfo?.state_code || KPC_BRAND.stateCode} | HSN {companyInfo?.hsn_code || '8480'})</div>
                    </div>
                    <a
                      href={companyInfo?.maps_url || DEFAULT_MAPS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-outline-kpc-cobalt"
                    >
                      <i className="bi bi-geo-alt-fill me-1"></i>Open on Google Maps
                    </a>
                  </div>
                </div>
              </div>
              <div className="col-lg-6">
                <div className="kpc-card p-4 h-100">
                  <div className="d-flex justify-content-between align-items-center mb-3">
                    <h4 className="fw-bold text-kpc-slate mb-0">Send Business Inquiry</h4>
                  </div>
                  {inqStatus && (
                    <div className={`alert ${inqStatus.startsWith('Error:') ? 'alert-danger' : 'alert-info'} py-2 small`}>
                      {inqStatus}
                    </div>
                  )}
                  <form ref={inqFormRef} noValidate onSubmit={handleInquirySubmit}>
                    <div className="row g-2">
                      <div className="col-md-6 kpc-field-wrap">
                        <input
                          data-field="name"
                          type="text"
                          className={`form-control form-control-sm ${inqErrors.name ? 'is-invalid' : ''}`}
                          placeholder="Your Name / Company"
                          value={inquiry.name}
                          onChange={(e) => {
                            setInquiry({ ...inquiry, name: e.target.value });
                            if (inqErrors.name) setInqErrors({});
                          }}
                          required
                        />
                        <FieldErrorBubble message={inqErrors.name} />
                      </div>
                      <div className="col-md-6 kpc-field-wrap">
                        <input
                          data-field="email"
                          type="email"
                          className={`form-control form-control-sm ${inqErrors.email ? 'is-invalid' : ''}`}
                          placeholder="Business Email"
                          value={inquiry.email}
                          onChange={(e) => {
                            setInquiry({ ...inquiry, email: e.target.value });
                            if (inqErrors.email) setInqErrors({});
                          }}
                          required
                        />
                        <FieldErrorBubble message={inqErrors.email} />
                      </div>
                      <div className="col-md-6 kpc-field-wrap">
                        <input
                          data-field="phone"
                          type="tel"
                          inputMode="numeric"
                          className={`form-control form-control-sm ${inqErrors.phone ? 'is-invalid' : ''}`}
                          placeholder="e.g. 8128884549"
                          value={inquiry.phone}
                          onChange={(e) => {
                            setInquiry({ ...inquiry, phone: sanitizeMobileDigits(e.target.value) });
                            if (inqErrors.phone) setInqErrors({});
                          }}
                        />
                        <FieldErrorBubble message={inqErrors.phone} />
                      </div>
                      <div className="col-md-6 kpc-field-wrap">
                        <input
                          data-field="subject"
                          type="text"
                          className={`form-control form-control-sm ${inqErrors.subject ? 'is-invalid' : ''}`}
                          placeholder="Subject (e.g. Pump Impeller Pattern)"
                          value={inquiry.subject}
                          onChange={(e) => {
                            setInquiry({ ...inquiry, subject: e.target.value });
                            if (inqErrors.subject) setInqErrors({});
                          }}
                          required
                        />
                        <FieldErrorBubble message={inqErrors.subject} />
                      </div>
                      <div className="col-12 kpc-field-wrap">
                        <textarea
                          data-field="message"
                          rows="3"
                          className={`form-control form-control-sm ${inqErrors.message ? 'is-invalid' : ''}`}
                          placeholder="Describe casting alloy, shrinkage allowance, quantity, and drawing availability..."
                          value={inquiry.message}
                          onChange={(e) => {
                            setInquiry({ ...inquiry, message: e.target.value });
                            if (inqErrors.message) setInqErrors({});
                          }}
                          required
                        ></textarea>
                        <FieldErrorBubble message={inqErrors.message} />
                      </div>
                    </div>
                    <button type="submit" className="btn btn-sm btn-kpc-slate mt-2">
                      Submit Inquiry to KPC Desk
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </section>
          {renderIndustrialFooter()}
        </>
      )}

      {/* Fullscreen Portfolio Lightbox */}
      {galleryLightbox && activeGalleryItem && (
        <div
          className="modal d-block"
          style={{ backgroundColor: 'rgba(11, 19, 43, 0.94)', zIndex: 1095 }}
          onClick={() => setGalleryLightbox(null)}
        >
          <div className="d-flex flex-column justify-content-center align-items-center h-100 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="d-flex justify-content-between align-items-center w-100 mb-2" style={{ maxWidth: '940px' }}>
              <div>
                <span className="badge bg-kpc-cobalt font-mono me-2">{activeGalleryItem.category_tag || 'Tooling'}</span>
                <span className="text-white fw-bold">{activeGalleryItem.title}</span>
              </div>
              <button className="btn btn-outline-light btn-sm" onClick={() => setGalleryLightbox(null)}>
                Close Lightbox
              </button>
            </div>
            <img
              src={activeGalleryItem.image_url}
              alt={activeGalleryItem.title}
              className="rounded shadow-lg bg-white"
              style={{ maxHeight: '72vh', maxWidth: '92vw', objectFit: 'contain' }}
            />
            {activeGalleryItem.subtitle_or_spec && (
              <div className="text-white-75 small font-mono mt-2 text-center">
                {activeGalleryItem.subtitle_or_spec}
              </div>
            )}
            {galleryLightbox.items.length > 1 && (
              <div className="d-flex align-items-center gap-3 mt-3">
                <button
                  className="btn btn-sm btn-outline-light"
                  onClick={() =>
                    setGalleryLightbox((prev) => ({
                      ...prev,
                      idx: (prev.idx - 1 + prev.items.length) % prev.items.length,
                    }))
                  }
                >
                  <i className="bi bi-chevron-left me-1"></i>Previous
                </button>
                <span className="text-white-50 font-mono small">
                  {galleryLightbox.idx + 1} / {galleryLightbox.items.length}
                </span>
                <button
                  className="btn btn-sm btn-outline-light"
                  onClick={() =>
                    setGalleryLightbox((prev) => ({
                      ...prev,
                      idx: (prev.idx + 1) % prev.items.length,
                    }))
                  }
                >
                  Next<i className="bi bi-chevron-right ms-1"></i>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
