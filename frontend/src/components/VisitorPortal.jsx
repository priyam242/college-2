import React, { useEffect, useState } from 'react';
import { KPC_BRAND, formatINR } from '../constants';
import { apiFetch } from '../services/api';
import KPCLogo from './KPCLogo';

const PORTFOLIO_FILTERS = ['All', 'Wooden Tooling', 'Metallic CNC', 'Core Boxes', 'Quality Inspection'];
const ODHAV_MAPS_URL =
  'https://www.google.com/maps/search/?api=1&query=L%2F564+G.I.D.C.+Estate+Odhav+Ahmedabad+382415';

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
  onGoToPortal,
  onOpenProductDetail,
}) {
  const hasPreloaded = Array.isArray(initialProducts) && initialProducts.length > 0;
  const [categories, setCategories] = useState(initialCategories || []);
  const [products, setProducts] = useState(initialProducts || []);
  const [mediaAssets, setMediaAssets] = useState(initialMediaAssets || []);
  const [portfolioFilter, setPortfolioFilter] = useState('All');
  const [search, setSearch] = useState(externalSearch || '');
  const [selectedCat, setSelectedCat] = useState('');
  const [materialFilter, setMaterialFilter] = useState('');

  // Portfolio / Infrastructure Lightbox state
  const [galleryLightbox, setGalleryLightbox] = useState(null); // { items: [], idx: 0 }

  const [inquiry, setInquiry] = useState({
    name: '',
    email: '',
    phone: '',
    subject: '',
    message: '',
  });
  const [inqStatus, setInqStatus] = useState('');

  const [loadingCat, setLoadingCat] = useState(!hasPreloaded);
  const [catError, setCatError] = useState(false);

  const loadCatalogue = async () => {
    if (products.length === 0) setLoadingCat(true);
    setCatError(false);
    try {
      const bundle = await apiFetch('/api/catalogue/home-bundle');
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
    if (Array.isArray(initialCategories) && initialCategories.length > 0) setCategories(initialCategories);
    if (Array.isArray(initialProducts) && initialProducts.length > 0) {
      setProducts(initialProducts);
      setLoadingCat(false);
      setCatError(false);
    }
    if (Array.isArray(initialMediaAssets) && initialMediaAssets.length > 0) setMediaAssets(initialMediaAssets);
  }, [initialCategories, initialProducts, initialMediaAssets]);

  useEffect(() => {
    if (!hasPreloaded) {
      loadCatalogue();
    }
  }, [refreshTrigger]);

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
    if (storeSection === 'all_products') {
      document.getElementById('catalogue')?.scrollIntoView({ behavior: 'smooth' });
    } else if (storeSection === 'infrastructure') {
      document.getElementById('infrastructure')?.scrollIntoView({ behavior: 'smooth' });
    } else if (storeSection === 'gallery' || storeSection === 'portfolio') {
      document.getElementById('portfolio')?.scrollIntoView({ behavior: 'smooth' });
    } else if (storeSection === 'contact') {
      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
    } else if (storeSection === 'home') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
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
    const matchesMat = !materialFilter || p.material.toLowerCase().includes(materialFilter.toLowerCase());
    return matchesSearch && matchesCat && matchesMat;
  });

  const heroAsset = mediaAssets.find((m) => m.section_key === 'HERO_BANNER');
  const logoAsset = mediaAssets.find((m) => m.section_key === 'LOGO');
  const infraItems = mediaAssets.filter((m) => m.section_key === 'INFRASTRUCTURE');
  const portfolioItems = mediaAssets.filter((m) => m.section_key === 'PORTFOLIO_GALLERY');
  const filteredPortfolio =
    portfolioFilter === 'All'
      ? portfolioItems
      : portfolioItems.filter((item) => (item.category_tag || '').toLowerCase() === portfolioFilter.toLowerCase());

  const showIndicativePrice = companyInfo?.catalogue_price_mode === 'INDICATIVE_REF';
  const resolvedHeroBannerUrl = heroAsset?.image_url || companyInfo?.banner_url || '/images/workshop-hero.jpg';
  const resolvedLogoUrl = companyInfo?.logo_url || logoAsset?.image_url || null;

  const handleInquirySubmit = async (e) => {
    e.preventDefault();
    setInqStatus('');
    try {
      await apiFetch('/api/billing/inquiries', {
        method: 'POST',
        body: JSON.stringify(inquiry),
      });
      setInqStatus('Inquiry submitted! Our Odhav engineering desk will respond shortly.');
      setInquiry({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) {
      setInqStatus(`Error: ${err.message}`);
    }
  };

  const activeGalleryItem = galleryLightbox ? galleryLightbox.items[galleryLightbox.idx] : null;

  return (
    <div>
      {/* SECTION 1 — Brand Logo & Hero Plant Banner */}
      <section className="kpc-hero py-5">
        <div className="container">
          <div className="row align-items-center g-4">
            <div className="col-lg-6">
              <div className="d-inline-flex align-items-center gap-2 bg-white bg-opacity-10 border border-info border-opacity-25 rounded-pill px-3 py-1 small mb-3">
                <span className="badge bg-kpc-cobalt font-mono">ISO 2768-f CNC</span>
                <span className="font-mono text-white-75">
                  Odhav G.I.D.C., Ahmedabad | GSTIN: {KPC_BRAND.gstin}
                </span>
              </div>
              <h1 className="display-5 fw-bold mb-3">
                {KPC_BRAND.name}
                <span className="d-block fs-4 fw-normal mt-2" style={{ color: '#93C5FD' }}>
                  {KPC_BRAND.tagline}
                </span>
              </h1>
              <p className="lead text-white-75 mb-4" style={{ fontSize: '1.05rem', lineHeight: '1.65' }}>
                Precision 5-Axis CNC Aluminium 6061, SG &amp; Grey Cast Iron, Match Plates, Cold-Box Core Assemblies &amp;
                Seasoned Burma Teak Foundry Tooling — backed by CAD/CAM engineering control and real-time 11-stage
                production tracking.
              </p>
              <div className="d-flex flex-wrap gap-2 mb-4">
                <a href="#catalogue" className="btn btn-kpc-amber btn-lg">
                  <i className="bi bi-grid-3x3-gap me-2"></i>Pattern Solutions
                </a>
                <a href="#portfolio" className="btn btn-outline-light btn-lg">
                  <i className="bi bi-images me-2"></i>Tooling Portfolio
                </a>
                {(!user || user.role_name === 'CUSTOMER') ? (
                  <button
                    className="btn btn-kpc-cobalt btn-lg"
                    onClick={() => (user ? onRequestCustomRFQ?.() : onOpenAuth())}
                  >
                    <i className="bi bi-file-earmark-arrow-up me-2"></i>
                    Request Custom RFQ
                  </button>
                ) : (
                  <a href="#infrastructure" className="btn btn-kpc-cobalt btn-lg">
                    <i className="bi bi-cpu me-2"></i>CNC &amp; Wood Units
                  </a>
                )}
              </div>
              <div className="row g-2 pt-2 border-top border-secondary border-opacity-50 small">
                <div className="col-4">
                  <div className="fw-bold font-mono text-white fs-6">±0.05 mm</div>
                  <div className="text-white-50">CMM Tolerance</div>
                </div>
                <div className="col-4">
                  <div className="fw-bold font-mono text-white fs-6">5-Axis VMC</div>
                  <div className="text-white-50">&amp; Teak Craft</div>
                </div>
                <div className="col-4">
                  <div className="fw-bold font-mono text-white fs-6">HSN 8480</div>
                  <div className="text-white-50">GST Certified</div>
                </div>
              </div>
            </div>
            <div className="col-lg-6">
              <div className="bg-white text-dark rounded-4 overflow-hidden shadow-lg border">
                <div className="position-relative">
                  <img
                    src={resolvedHeroBannerUrl}
                    alt={heroAsset?.title || 'Khodel Pattern Craft Odhav CNC Machining Workshop'}
                    className="w-100"
                    style={{ height: '275px', objectFit: 'cover', display: 'block' }}
                  />
                  <div
                    className="position-absolute bottom-0 start-0 end-0 px-3 py-2 text-white d-flex justify-content-between align-items-center"
                    style={{ background: 'linear-gradient(transparent, rgba(11,19,43,0.92))' }}
                  >
                    <span className="small fw-semibold">
                      <i className="bi bi-geo-alt-fill text-kpc-amber me-1"></i>
                      {heroAsset?.title || 'Odhav G.I.D.C. Precision Unit'}
                    </span>
                    <span className="badge bg-kpc-cobalt font-mono">CNC Tooling + 11-Stage QC</span>
                  </div>
                </div>
                <div className="p-3 bg-white">
                  <div className="d-flex align-items-center gap-3 mb-2 pb-2 border-bottom">
                    <KPCLogo size={46} customLogoUrl={resolvedLogoUrl} />
                    <div>
                      <h6 className="fw-bold text-kpc-slate mb-0">Verified B2B Foundry Tooling Partner</h6>
                      <small className="text-muted font-mono">{KPC_BRAND.phoneLandline} | {KPC_BRAND.phoneMobile}</small>
                    </div>
                  </div>
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-muted">
                    <span>
                      <i className="bi bi-building-fill-check text-kpc-cobalt me-2"></i>
                      <strong>Plant:</strong> {KPC_BRAND.address}
                    </span>
                    <a
                      href={ODHAV_MAPS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-outline-kpc-cobalt py-0"
                    >
                      <i className="bi bi-pin-map me-1"></i>Directions
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How Our Pattern Order Process Works — 4-Step Visual Timeline */}
      <section className="bg-white border-bottom py-4">
        <div className="container">
          <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
            <div>
              <span className="badge bg-kpc-cobalt font-mono mb-1">END-TO-END FOUNDRY WORKFLOW</span>
              <h5 className="fw-bold text-kpc-slate mb-0">How Our Pattern Order Process Works</h5>
            </div>
            <span className="small text-muted font-mono">
              Transparent Engineering · Official GST Quote · Live 11-Stage Tracking
            </span>
          </div>
          <div className="row g-3">
            {[
              ['1', 'Select Pattern or Upload CAD', 'Choose a standard tooling reference or attach .STEP, .IGES, .DWG, or .PDF drawings.', 'bi-box-seam'],
              ['2', 'Engineering Review & Official GST Quote', 'Our pattern engineers verify shrinkage & draft allowance and send an itemised GST quote.', 'bi-file-earmark-check'],
              ['3', '5-Axis CNC / Burma Teak Fabrication', 'Precision VMC aluminum/cast-iron machining or seasoned Burma Teak joinery at Odhav Unit-1.', 'bi-cpu'],
              ['4', 'CMM QC Report & Foundry Dispatch', '±0.05 mm CMM inspection, epoxy pattern coating & GST-billed dispatch ready for moulding.', 'bi-truck'],
            ].map(([step, title, desc, icon], idx, arr) => (
              <div key={step} className="col-md-6 col-lg-3">
                <div className="kpc-process-card">
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <span className="kpc-process-num">{step}</span>
                    {idx < arr.length - 1 ? (
                      <i className="bi bi-arrow-right text-kpc-amber d-none d-lg-inline"></i>
                    ) : (
                      <i className="bi bi-check2-circle text-success"></i>
                    )}
                  </div>
                  <div className="fw-bold text-kpc-slate small mb-1">
                    <i className={`bi ${icon} text-kpc-cobalt me-1`}></i>{title}
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.78rem', lineHeight: '1.45' }}>
                    {desc}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 2 — Standard & Custom Pattern Catalogue (Pattern Solutions) */}
      <section id="catalogue" className="container py-5 kpc-section-anchor">
        <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
          <div>
            <span className="badge bg-kpc-cobalt font-mono mb-1">PATTERN SOLUTIONS</span>
            <h2 className="fw-bold text-kpc-slate mb-0">Standard &amp; Custom Foundry Pattern Catalogue</h2>
            <small className="text-muted">
              Tooling engineered to casting alloy, shrinkage allowance, parting line &amp; CMM tolerance grade.
            </small>
          </div>
          {!loadingCat && !catError && (
            <div className="d-flex align-items-center gap-2">
              <span className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 px-3 py-2 font-mono">
                <i className="bi bi-check-circle me-1"></i>Ready to Fabricate • GST Verified Store
              </span>
              <span className="badge bg-kpc-slate text-white px-3 py-2 font-mono">
                {filteredProducts.length} Product{filteredProducts.length === 1 ? '' : 's'}
              </span>
            </div>
          )}
        </div>

        <div className="kpc-card p-3 mb-4">
          <div className="row g-2">
            <div className="col-md-5">
              <input
                type="text"
                className="form-control"
                placeholder="Search pattern name, SKU, crankcase, impeller, valve..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="col-md-4">
              <select
                className="form-select"
                value={selectedCat}
                onChange={(e) => setSelectedCat(e.target.value)}
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <select
                className="form-select"
                value={materialFilter}
                onChange={(e) => setMaterialFilter(e.target.value)}
              >
                <option value="">All Materials</option>
                <option value="Aluminium">Aluminium 6061</option>
                <option value="Teak">Burma Teak Wood</option>
                <option value="Cast Iron">Cast Iron / SG Iron</option>
                <option value="Pine">Pine Wood</option>
              </select>
            </div>
          </div>
        </div>

        {catError ? (
          <div className="kpc-card p-4 text-center">
            <i className="bi bi-wifi-off fs-2 text-kpc-amber"></i>
            <h5 className="fw-bold text-kpc-slate mt-2">Catalogue Connection Interrupted</h5>
            <p className="small text-muted mb-3">Unable to reach the pattern catalogue service right now.</p>
            <button className="btn btn-sm btn-kpc-cobalt" onClick={loadCatalogue}>
              <i className="bi bi-arrow-clockwise me-1"></i>Reconnect Catalogue
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="kpc-card p-5 text-center">
            <i className="bi bi-tools fs-2 text-kpc-cobalt"></i>
            <h5 className="fw-bold text-kpc-slate mt-2">
              {products.length === 0 ? 'Custom Tooling Manufactured to Your CAD' : 'No Matching Patterns Found'}
            </h5>
            <p className="small text-muted mb-3">
              {products.length === 0
                ? 'Submit your .STEP, .IGES, .STL, .DWG or PDF blueprint to receive an engineering-verified quotation.'
                : 'Clear active search or material filters to browse all foundry pattern capabilities.'}
            </p>
            {products.length > 0 ? (
              <button
                className="btn btn-sm btn-outline-kpc-slate"
                onClick={() => {
                  setSearch('');
                  setSelectedCat('');
                  setMaterialFilter('');
                }}
              >
                Reset Filters
              </button>
            ) : (
              <button className="btn btn-sm btn-kpc-cobalt" onClick={() => (user ? onGoToPortal() : onOpenAuth())}>
                Submit Custom CAD RFQ
              </button>
            )}
          </div>
        ) : (
          <div className="row g-4">
            {filteredProducts.map((p) => (
              <div key={p.id} className="col-md-6 col-lg-4">
                <div
                  className="kpc-card kpc-product-card h-100 d-flex flex-column overflow-hidden"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onOpenProductDetail?.(p)}
                >
                  <div className="position-relative overflow-hidden" style={{ aspectRatio: '16 / 10' }}>
                    <img
                      src={p.image_url}
                      alt={p.name}
                      className="w-100 h-100 border-bottom kpc-showcase-img"
                      style={{ objectFit: 'cover', background: '#F1F5F9' }}
                    />
                    <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-slate font-mono">
                      {p.category_name || p.pattern_type}
                    </span>
                    {p.images && p.images.length > 1 && (
                      <span className="position-absolute bottom-0 end-0 m-2 badge bg-kpc-slate font-mono">
                        <i className="bi bi-images me-1"></i>{p.images.length} photos
                      </span>
                    )}
                  </div>
                  <div className="p-3 d-flex flex-column flex-grow-1">
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <span className="badge bg-light text-kpc-slate border font-mono">{p.sku}</span>
                      <span className="badge bg-light text-kpc-cobalt border font-mono">{p.tolerance_grade}</span>
                    </div>
                    <h5 className="fw-bold text-kpc-slate mt-1 mb-1">{p.name}</h5>
                    <div className="small text-muted mb-1">
                      <strong>Materials:</strong> {p.material} / Burma Teak / Pine / Al 6061 / Cast Iron
                    </div>
                    <div className="small text-muted mb-2 font-mono" style={{ fontSize: '0.76rem' }}>
                      {p.dimensions_mm} • High-Cycle Casting Life
                    </div>
                    <p className="small text-muted flex-grow-1 mb-2">{p.description}</p>

                    <div className="border-top pt-2 mb-3">
                      <div className="d-flex justify-content-between align-items-baseline">
                        <div>
                          {showIndicativePrice ? (
                            <>
                              <span className="fs-6 fw-bold text-kpc-slate font-mono">
                                Indicative From {formatINR(p.base_price_inr)}
                              </span>
                              <small className="text-muted ms-1">+ GST</small>
                            </>
                          ) : (
                            <span className="fw-bold text-kpc-cobalt small">
                              Price on Drawing &amp; Size
                            </span>
                          )}
                        </div>
                        <span className="small text-kpc-amber fw-semibold font-mono">
                          {p.avg_rating || '5.0'} ★
                        </span>
                      </div>
                      <div className="mt-1">
                        <span
                          className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 font-mono"
                          style={{ fontSize: '0.72rem' }}
                        >
                          <i className="bi bi-check2-circle me-1"></i>Custom B2B Quote • Typical {p.lead_time_days} Days
                        </span>
                      </div>
                    </div>

                    <div className="d-grid">
                      <button
                        type="button"
                        className="btn btn-sm btn-kpc-amber fw-semibold"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenProductDetail?.(p);
                        }}
                      >
                        View Specs &amp; Order Pattern <i className="bi bi-arrow-right ms-1"></i>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 3 — Shop-Floor Machinery & Infrastructure Showcase */}
      <section id="infrastructure" className="bg-white border-top border-bottom py-5 kpc-section-anchor">
        <div className="container">
          <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
            <div>
              <span className="badge bg-kpc-slate font-mono mb-1">INFRASTRUCTURE &amp; PLANT BAYS</span>
              <h2 className="fw-bold text-kpc-slate mb-0">Shop-Floor Machinery &amp; Infrastructure Showcase</h2>
              <small className="text-muted">
                Odhav G.I.D.C. facility equipped for heavy wooden pattern joinery, multi-axis CNC machining, and CMM inspection.
              </small>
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
            {(infraItems.length > 0
              ? infraItems
              : [
                  {
                    id: 'fallback-vmc',
                    title: '5-Axis CNC / VMC Machining Bay',
                    subtitle_or_spec: 'Max Bed: 1400 x 800 x 700 mm | Accuracy: ±0.02 mm | .STEP / .IGES CAM',
                    category_tag: 'Machinery',
                    image_url: '/images/infra-vmc-bay.jpg',
                  },
                  {
                    id: 'fallback-teak',
                    title: 'Seasoned Burma Teak & Pine Pattern Shop',
                    subtitle_or_spec: 'Split-Flange Joinery, Brass Dowels & Controlled Timber Conditioning',
                    category_tag: 'Woodworking',
                    image_url: '/images/wooden-pattern.jpg',
                  },
                  {
                    id: 'fallback-cmm',
                    title: 'CMM Metrology & Surface Coating Bay',
                    subtitle_or_spec: 'ISO 2768-f First-Article CMM Report & Industrial Release Lacquer Finish',
                    category_tag: 'Quality Lab',
                    image_url: '/images/infra-cmm-bay.jpg',
                  },
                ]
            ).map((bay, idx, arr) => (
              <div key={bay.id} className="col-md-6 col-lg-4">
                <div className="kpc-card kpc-product-card h-100 overflow-hidden d-flex flex-column">
                  <div
                    className="position-relative overflow-hidden"
                    style={{ aspectRatio: '16 / 10', cursor: 'zoom-in' }}
                    onClick={() => setGalleryLightbox({ items: arr, idx })}
                  >
                    <img
                      src={bay.image_url}
                      alt={bay.title}
                      className="w-100 h-100 kpc-showcase-img border-bottom"
                      style={{ objectFit: 'cover' }}
                    />
                    <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-slate font-mono">
                      {bay.category_tag || 'Plant Bay'}
                    </span>
                    <span className="position-absolute bottom-0 end-0 m-2 badge bg-dark bg-opacity-75">
                      <i className="bi bi-arrows-fullscreen me-1"></i>Inspect
                    </span>
                  </div>
                  <div className="p-3 d-flex flex-column flex-grow-1">
                    <h5 className="fw-bold text-kpc-slate mb-1">{bay.title}</h5>
                    <p className="small text-muted mb-0 font-mono" style={{ lineHeight: '1.5' }}>
                      {bay.subtitle_or_spec}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="kpc-card p-3 mt-4 bg-light">
            <div className="row g-3 text-center text-md-start align-items-center small">
              <div className="col-md-3">
                <strong className="text-kpc-slate d-block">Max VMC Bed Capacity</strong>
                <span className="font-mono text-kpc-cobalt">1400 × 800 × 700 mm</span>
              </div>
              <div className="col-md-3">
                <strong className="text-kpc-slate d-block">Machining Tolerance</strong>
                <span className="font-mono text-kpc-cobalt">ISO 2768-f / ±0.05 mm</span>
              </div>
              <div className="col-md-3">
                <strong className="text-kpc-slate d-block">Accepted CAD Formats</strong>
                <span className="font-mono text-kpc-slate">.STEP, .IGES, .STL, .DWG, .PDF</span>
              </div>
              <div className="col-md-3">
                <strong className="text-kpc-slate d-block">Quality Verification</strong>
                <span className="font-mono text-success">CMM + Shrinkage Check</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4 — Completed Tooling & Inspection Portfolio Gallery */}
      <section id="portfolio" className="container py-5 kpc-section-anchor">
        <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
          <div>
            <span className="badge bg-kpc-amber font-mono mb-1">INSPECTION &amp; COMPLETED WORK</span>
            <h2 className="fw-bold text-kpc-slate mb-0">Completed Tooling &amp; Inspection Portfolio Gallery</h2>
            <small className="text-muted">
              Click any photograph to open fullscreen Lightbox zoom for parting line, core print, and finish inspection.
            </small>
          </div>
          <div className="d-flex flex-wrap gap-2">
            {PORTFOLIO_FILTERS.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`btn btn-sm ${portfolioFilter === cat ? 'btn-kpc-slate' : 'btn-outline-kpc-slate'}`}
                onClick={() => setPortfolioFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {filteredPortfolio.length === 0 ? (
          <div className="kpc-card p-5 text-center text-muted">
            No portfolio photos under <strong>{portfolioFilter}</strong>. Select &ldquo;All&rdquo; or upload in Media Hub.
          </div>
        ) : (
          <div className="row g-4">
            {filteredPortfolio.map((item, idx) => (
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
                    <span className="position-absolute bottom-0 end-0 m-2 badge bg-dark bg-opacity-75">
                      <i className="bi bi-zoom-in me-1"></i>Lightbox
                    </span>
                  </div>
                  <div className="p-3">
                    <h6 className="fw-bold text-kpc-slate mb-1">{item.title}</h6>
                    <div className="small text-muted font-mono">{item.subtitle_or_spec}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 5 — Industries We Serve, Technical Capabilities & Inquiry */}
      <section id="capabilities" className="container pb-5 kpc-section-anchor">
        <div className="kpc-card p-4 mb-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <div>
              <span className="badge bg-kpc-cobalt font-mono mb-1">INDUSTRIES &amp; CAPABILITIES</span>
              <h4 className="fw-bold text-kpc-slate mb-0">Industries We Serve</h4>
            </div>
            <a
              href={ODHAV_MAPS_URL}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm btn-outline-kpc-cobalt"
            >
              <i className="bi bi-geo-alt-fill me-1"></i>Open Odhav G.I.D.C. Plant on Google Maps
            </a>
          </div>
          <div className="row g-3">
            {[
              ['Pumps & Valves', 'Centrifugal volutes, multi-vane impellers & flanged gate valve bodies.', 'bi-droplet-half'],
              ['Tractor & Automotive Blocks', 'Cylinder crankcases, differential housings & high-pressure match plates.', 'bi-gear-wide-connected'],
              ['Heavy Gearbox Housings', 'Split reduction gearbox patterns with balanced runner-riser systems.', 'bi-boxes'],
              ['Industrial Compressors', 'Finned cylinder liners, multi-cavity water jackets & shell core boxes.', 'bi-fan'],
            ].map(([name, desc, icon]) => (
              <div key={name} className="col-md-6 col-lg-3">
                <div className="p-3 rounded-3 border bg-light h-100">
                  <div className="fw-bold text-kpc-slate mb-1">
                    <i className={`bi ${icon} text-kpc-cobalt me-2`}></i>{name}
                  </div>
                  <div className="small text-muted">{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div id="contact" className="row g-4 kpc-section-anchor">
          <div className="col-lg-6">
            <div className="kpc-card p-4 h-100 d-flex flex-column justify-content-between">
              <div>
                <h4 className="fw-bold text-kpc-slate mb-3">
                  <i className="bi bi-building-gear text-kpc-cobalt me-2"></i>About Khodel Pattern Craft
                </h4>
                <p className="small text-muted">
                  Headquartered at <strong>{KPC_BRAND.address}</strong>, Khodel Pattern Craft engineers industrial
                  wooden and metallic foundry patterns for pump OEMs, tractor engines, industrial valves, and heavy
                  gearbox manufacturers across Gujarat and India.
                </p>
                <a
                  href={ODHAV_MAPS_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-outline-kpc-slate mb-3"
                >
                  <i className="bi bi-map me-1"></i>View L/564, G.I.D.C. Odhav on Google Maps
                </a>
              </div>
              <div className="row g-2 text-center mt-2">
                <div className="col-4">
                  <div className="p-2 rounded bg-light border">
                    <div className="fw-bold text-kpc-slate font-mono fs-5">11-Stage</div>
                    <div className="small text-muted">Live Tracking</div>
                  </div>
                </div>
                <div className="col-4">
                  <div className="p-2 rounded bg-light border">
                    <div className="fw-bold text-kpc-cobalt font-mono fs-5">±0.05 mm</div>
                    <div className="small text-muted">CMM Precision</div>
                  </div>
                </div>
                <div className="col-4">
                  <div className="p-2 rounded bg-light border">
                    <div className="fw-bold text-kpc-amber font-mono fs-5">HSN 8480</div>
                    <div className="small text-muted">GST Compliant</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-lg-6">
            <div className="kpc-card p-4 h-100">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h4 className="fw-bold text-kpc-slate mb-0">
                  <i className="bi bi-envelope-paper text-kpc-amber me-2"></i>Send Business Inquiry
                </h4>
                <a
                  href="https://wa.me/919979231737?text=Hello%20KPC%20Engineering%20Desk,%20we%20have%20an%20inquiry."
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-success"
                >
                  <i className="bi bi-whatsapp me-1"></i>Chat Now
                </a>
              </div>
              {inqStatus && <div className="alert alert-info py-2 small">{inqStatus}</div>}
              <form onSubmit={handleInquirySubmit}>
                <div className="row g-2">
                  <div className="col-md-6">
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Your Name / Company"
                      value={inquiry.name}
                      onChange={(e) => setInquiry({ ...inquiry, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-md-6">
                    <input
                      type="email"
                      className="form-control form-control-sm"
                      placeholder="Business Email"
                      value={inquiry.email}
                      onChange={(e) => setInquiry({ ...inquiry, email: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-md-6">
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Phone (+91 ...)"
                      value={inquiry.phone}
                      onChange={(e) => setInquiry({ ...inquiry, phone: e.target.value })}
                    />
                  </div>
                  <div className="col-md-6">
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Subject (e.g. Pump Impeller Pattern)"
                      value={inquiry.subject}
                      onChange={(e) => setInquiry({ ...inquiry, subject: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-12">
                    <textarea
                      rows="2"
                      className="form-control form-control-sm"
                      placeholder="Describe casting alloy, shrinkage, quantity, and drawing availability..."
                      value={inquiry.message}
                      onChange={(e) => setInquiry({ ...inquiry, message: e.target.value })}
                      required
                    ></textarea>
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

      {/* Fullscreen Portfolio / Infrastructure Lightbox */}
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
