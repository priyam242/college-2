import React, { useEffect, useState } from 'react';
import { KPC_BRAND, formatINR } from '../constants';
import { validateCadFiles } from '../utils/imageCompressor';

function parseDimensions(dimStr) {
  const nums = String(dimStr || '').match(/\d+(\.\d+)?/g);
  if (nums && nums.length >= 3) {
    return {
      length_mm: Number(nums[0]),
      width_mm: Number(nums[1]),
      height_mm: Number(nums[2]),
    };
  }
  return { length_mm: 540, width_mm: 380, height_mm: 260 };
}

function defaultMaterialOption(prodMat) {
  const s = String(prodMat || '').toLowerCase();
  if (s.includes('teak')) return 'Seasoned Burma Teak Wood';
  if (s.includes('pine') || s.includes('wood')) return 'Pine / Hardwood';
  if (s.includes('alum') || s.includes('al ')) return 'CNC Aluminium 6061';
  if (s.includes('cast') || s.includes('sg')) return 'Cast Iron / SG Iron';
  if (s.includes('epoxy') || s.includes('resin')) return 'Epoxy / Resin';
  return 'Seasoned Burma Teak Wood';
}

export default function ProductDetailPage({
  product,
  companyInfo,
  onBack,
  onSubmitPatternInquiry,
}) {
  const photos =
    product.images && product.images.length > 0
      ? product.images
      : [{ id: 'primary', image_url: product.image_url, alt_text: product.name, is_primary: true }];

  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [galleryPaused, setGalleryPaused] = useState(false);
  const [zoomModal, setZoomModal] = useState(false);
  const [activeTab, setActiveTab] = useState('specs');
  const [submitting, setSubmitting] = useState(false);

  const dims = parseDimensions(product.dimensions_mm);
  const [orderType, setOrderType] = useState('STANDARD');
  const [materialPref, setMaterialPref] = useState(defaultMaterialOption(product.material));
  const [lengthMm, setLengthMm] = useState(dims.length_mm);
  const [widthMm, setWidthMm] = useState(dims.width_mm);
  const [heightMm, setHeightMm] = useState(dims.height_mm);
  const [quantity, setQuantity] = useState(product.min_order_qty || 1);
  const [castingAlloy, setCastingAlloy] = useState('Grey Cast Iron');
  const [shrinkage, setShrinkage] = useState('1.0%');
  const [draftAngle, setDraftAngle] = useState('1.5°');
  const [coreBoxRequired, setCoreBoxRequired] = useState(true);
  const [notes, setNotes] = useState('');
  const [cadFiles, setCadFiles] = useState([]);
  const [externalCadUrl, setExternalCadUrl] = useState('');
  const [cadError, setCadError] = useState('');
  const [showAdvancedSpecs, setShowAdvancedSpecs] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    const parsed = parseDimensions(product.dimensions_mm);
    setOrderType('STANDARD');
    setMaterialPref(defaultMaterialOption(product.material));
    setLengthMm(parsed.length_mm);
    setWidthMm(parsed.width_mm);
    setHeightMm(parsed.height_mm);
    setQuantity(product.min_order_qty || 1);
    setCadFiles([]);
    setExternalCadUrl('');
    setCadError('');
    setNotes('');
  }, [product?.id]);

  useEffect(() => {
    if (photos.length <= 1 || galleryPaused || zoomModal) return undefined;
    const id = setInterval(() => {
      setActivePhotoIdx((idx) => (idx + 1) % photos.length);
    }, 4500);
    return () => clearInterval(id);
  }, [photos.length, galleryPaused, zoomModal]);

  const safePhotoIdx = activePhotoIdx < photos.length ? activePhotoIdx : 0;
  const activeImg = photos[safePhotoIdx]?.image_url || product.image_url;

  const showIndicativePrice = companyInfo?.catalogue_price_mode === 'INDICATIVE_REF';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        product_id: product.id,
        order_type: orderType,
        title:
          orderType === 'STANDARD'
            ? `${product.name} (Standard Reference)`
            : `${product.name} (Custom Size / Drawing)`,
        pattern_type: product.pattern_type || 'Split Pattern',
        material_preference: materialPref,
        length_mm: Number(lengthMm) || 450,
        width_mm: Number(widthMm) || 350,
        height_mm: Number(heightMm) || 220,
        complexity: 'MEDIUM',
        core_boxes_count: coreBoxRequired ? 1 : 0,
        quantity: Number(quantity) || 1,
        tolerance_spec: product.tolerance_grade || '±0.05 mm',
        casting_alloy: castingAlloy,
        shrinkage_allowance: shrinkage,
        draft_angle: draftAngle,
        core_box_required: coreBoxRequired,
        application_industry: product.application || 'Foundry Casting',
        external_cad_url: externalCadUrl.trim() || '',
        notes:
          notes ||
          `Pattern Inquiry from Catalogue: ${product.sku} (${
            orderType === 'STANDARD' ? 'Standard Reference Pattern' : 'Custom Modified Size / Drawing'
          })`,
      };
      await onSubmitPatternInquiry?.(payload, cadFiles);
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappText = encodeURIComponent(
    `Hello KPC Engineering Desk,\nI want to discuss a Pattern Order Inquiry for:\n` +
      `• Pattern: ${product.name} (${product.sku})\n` +
      `• Order Type: ${orderType === 'STANDARD' ? 'Standard Reference' : 'Custom Modified Size'}\n` +
      `• Material: ${materialPref}\n` +
      `• Dimensions: ${lengthMm} x ${widthMm} x ${heightMm} mm | Qty: ${quantity} Set(s)\n` +
      `• Casting Metal: ${castingAlloy} | Shrinkage: ${shrinkage} | Core Box: ${coreBoxRequired ? 'Yes' : 'No'}`
  );

  return (
    <div className="container py-4">
      {/* Breadcrumb + Back button */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <nav aria-label="breadcrumb">
          <ol className="breadcrumb mb-0 small">
            <li className="breadcrumb-item">
              <button type="button" className="btn btn-link btn-sm p-0 text-decoration-none" onClick={onBack}>
                Home
              </button>
            </li>
            <li className="breadcrumb-item">
              <button type="button" className="btn btn-link btn-sm p-0 text-decoration-none" onClick={onBack}>
                {product.category_name || 'Pattern Catalogue'}
              </button>
            </li>
            <li className="breadcrumb-item active text-kpc-slate fw-semibold" aria-current="page">
              {product.name}
            </li>
          </ol>
        </nav>
        <button type="button" className="btn btn-sm btn-outline-kpc-slate" onClick={onBack}>
          <i className="bi bi-arrow-left me-1"></i>Back to Pattern Catalogue
        </button>
      </div>

      {/* Main Split View: Multi-Photo Gallery Left | Interactive Pattern Booking Box Right */}
      <div className="row g-4">
        {/* Left: Zoomable Multi-Photo Gallery & Blueprint Specs */}
        <div className="col-lg-5">
          <div className="kpc-card p-3" style={{ position: 'sticky', top: '88px', zIndex: 1 }}>
            <div
              className="position-relative border rounded overflow-hidden bg-light d-flex align-items-center justify-content-center"
              style={{ aspectRatio: '4 / 3', cursor: 'zoom-in' }}
              onMouseEnter={() => setGalleryPaused(true)}
              onMouseLeave={() => setGalleryPaused(false)}
              onClick={() => setZoomModal(true)}
              title="Click to inspect surface finish in full screen"
            >
              <img
                src={activeImg}
                alt={product.name}
                className="w-100 h-100"
                style={{ objectFit: 'contain', padding: '10px' }}
              />
              <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-slate font-mono">
                {product.category_name || product.pattern_type}
              </span>
              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 start-0 translate-middle-y ms-2 rounded-circle"
                    style={{ width: '32px', height: '32px', zIndex: 2 }}
                    aria-label="Previous product photo"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivePhotoIdx((idx) => (idx - 1 + photos.length) % photos.length);
                    }}
                  >
                    &lsaquo;
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-dark bg-opacity-75 position-absolute top-50 end-0 translate-middle-y me-2 rounded-circle"
                    style={{ width: '32px', height: '32px', zIndex: 2 }}
                    aria-label="Next product photo"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivePhotoIdx((idx) => (idx + 1) % photos.length);
                    }}
                  >
                    &rsaquo;
                  </button>
                  <div
                    className="position-absolute bottom-0 start-0 m-2 d-flex align-items-center gap-1 bg-dark bg-opacity-75 rounded-pill px-2 py-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {photos.map((img, i) => (
                      <button
                        key={img.id || i}
                        type="button"
                        aria-label={`View photo ${i + 1}`}
                        onClick={() => setActivePhotoIdx(i)}
                        style={{
                          width: i === safePhotoIdx ? '16px' : '7px',
                          height: '7px',
                          borderRadius: '999px',
                          border: 0,
                          padding: 0,
                          backgroundColor: i === safePhotoIdx ? '#F59E0B' : 'rgba(255,255,255,0.55)',
                          transition: 'all 0.2s ease',
                        }}
                      />
                    ))}
                  </div>
                </>
              )}
              <span className="position-absolute bottom-0 end-0 m-2 badge bg-dark bg-opacity-75 font-mono">
                <i className="bi bi-arrows-fullscreen me-1"></i>Inspect Zoom
              </span>
            </div>

            {photos.length > 1 && (
              <div className="d-flex flex-wrap gap-2 mt-3">
                {photos.map((img, idx) => (
                  <button
                    key={img.id || idx}
                    type="button"
                    className={`p-1 rounded border bg-white ${
                      idx === safePhotoIdx ? 'border-primary border-2 shadow-sm' : 'border-secondary-subtle'
                    }`}
                    style={{ width: '74px', height: '58px' }}
                    onClick={() => setActivePhotoIdx(idx)}
                  >
                    <img
                      src={img.image_url}
                      alt={img.alt_text || `${product.name} ${idx + 1}`}
                      className="w-100 h-100 rounded"
                      style={{ objectFit: 'cover' }}
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Quick Engineering Badges */}
            <div className="row g-2 mt-3 small">
              <div className="col-6">
                <div className="p-2 rounded bg-light border">
                  <div className="text-muted" style={{ fontSize: '0.72rem' }}>CMM / Pattern Accuracy</div>
                  <div className="fw-bold text-kpc-cobalt font-mono">{product.tolerance_grade || '±0.05 mm'}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="p-2 rounded bg-light border">
                  <div className="text-muted" style={{ fontSize: '0.72rem' }}>Typical Dispatch Lead</div>
                  <div className="fw-bold text-kpc-slate font-mono">{product.lead_time_days} Working Days</div>
                </div>
              </div>
              <div className="col-6">
                <div className="p-2 rounded bg-light border">
                  <div className="text-muted" style={{ fontSize: '0.72rem' }}>Reference Material</div>
                  <div className="fw-semibold text-kpc-slate">{product.material}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="p-2 rounded bg-light border">
                  <div className="text-muted" style={{ fontSize: '0.72rem' }}>HSN Tax Classification</div>
                  <div className="fw-bold font-mono text-kpc-slate">HSN {product.hsn_code || '8480'} (18% GST)</div>
                </div>
              </div>
            </div>

            <div className="mt-3 p-3 bg-light rounded border small">
              <div className="fw-bold text-kpc-slate mb-1">
                <i className="bi bi-info-circle text-kpc-cobalt me-1"></i>Overview &amp; Foundry Application
              </div>
              <p className="text-muted mb-1">{product.description}</p>
              <div className="font-mono text-kpc-slate" style={{ fontSize: '0.76rem' }}>
                <strong>Typical Castings:</strong> {product.application}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Interactive Pattern Configuration & Order Booking Box */}
        <div className="col-lg-7">
          <form onSubmit={handleSubmit} className="kpc-card p-4">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 border-bottom pb-3 mb-3">
              <div>
                <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                  <span className="badge bg-light text-kpc-slate border font-mono">{product.sku}</span>
                  <span className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25">
                    Custom B2B Engineering Quote
                  </span>
                </div>
                <h2 className="h4 fw-bold text-kpc-slate mb-0">{product.name}</h2>
              </div>
              <div className="text-end" style={{ maxWidth: '300px' }}>
                {orderType === 'CUSTOM' ? (
                  <div className="fw-bold text-kpc-cobalt small">
                    Custom Engineered Tooling — Quoted After Drawing &amp; Size Review
                  </div>
                ) : showIndicativePrice ? (
                  <>
                    <div className="small text-muted">Indicative Reference Price</div>
                    <div className="fs-4 fw-bold text-kpc-slate font-mono">
                      {formatINR(product.base_price_inr)} <small className="fs-6 fw-normal text-muted">+ 18% GST</small>
                    </div>
                  </>
                ) : (
                  <div className="fw-bold text-kpc-cobalt small">
                    Official Quote on Standard Spec
                  </div>
                )}
              </div>
            </div>

            {/* 1. Order Type */}
            <div className="mb-3">
              <label className="form-label small fw-bold text-kpc-slate mb-1">
                1. Pattern Order Type
              </label>
              <div className="row g-2">
                <div className="col-sm-6">
                  <button
                    type="button"
                    className={`btn btn-sm w-100 text-start p-2 ${
                      orderType === 'STANDARD' ? 'btn-kpc-slate text-white' : 'btn-outline-secondary bg-white text-dark'
                    }`}
                    onClick={() => {
                      const refDims = parseDimensions(product.dimensions_mm);
                      setOrderType('STANDARD');
                      setLengthMm(refDims.length_mm);
                      setWidthMm(refDims.width_mm);
                      setHeightMm(refDims.height_mm);
                    }}
                  >
                    <div className="fw-semibold">Standard Reference Pattern</div>
                    <div style={{ fontSize: '0.72rem', opacity: 0.85 }}>Fabricate as shown with reference geometry</div>
                  </button>
                </div>
                <div className="col-sm-6">
                  <button
                    type="button"
                    className={`btn btn-sm w-100 text-start p-2 ${
                      orderType === 'CUSTOM' ? 'btn-kpc-slate text-white' : 'btn-outline-secondary bg-white text-dark'
                    }`}
                    onClick={() => setOrderType('CUSTOM')}
                  >
                    <div className="fw-semibold">Custom Modified Size / My Drawing</div>
                    <div style={{ fontSize: '0.72rem', opacity: 0.85 }}>Tailored L×W×H dimensions or CAD blueprint</div>
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Material & Quantity */}
            <div className="row g-3 mb-3">
              <div className="col-md-8">
                <label className="form-label small fw-bold text-kpc-slate mb-1">2. Pattern Material</label>
                <select
                  className="form-select form-select-sm"
                  value={materialPref}
                  onChange={(e) => setMaterialPref(e.target.value)}
                >
                  <option>Seasoned Burma Teak Wood</option>
                  <option>Pine / Hardwood</option>
                  <option>CNC Aluminium 6061</option>
                  <option>Cast Iron / SG Iron</option>
                  <option>Epoxy / Resin</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label small fw-bold text-kpc-slate mb-1">Quantity (Sets)</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  className="form-control form-control-sm font-mono"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  required
                />
              </div>
            </div>

            {/* 3. Custom L×W×H ONLY when Custom Size / Drawing is selected */}
            {orderType === 'CUSTOM' ? (
              <div className="mb-3">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                  <label className="form-label small fw-bold text-kpc-slate mb-0">
                    Required Dimensions (mm) &mdash; Length &times; Width &times; Height
                  </label>
                  <span className="badge bg-info bg-opacity-10 text-kpc-cobalt border font-mono" style={{ fontSize: '0.68rem' }}>
                    Custom L&times;W&times;H
                  </span>
                </div>
                <div className="row g-2">
                  <div className="col-4">
                    <div className="input-group input-group-sm">
                      <span className="input-group-text">L</span>
                      <input
                        type="number"
                        min="10"
                        aria-label="Length in mm"
                        className="form-control font-mono"
                        value={lengthMm}
                        onChange={(e) => setLengthMm(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="input-group input-group-sm">
                      <span className="input-group-text">W</span>
                      <input
                        type="number"
                        min="10"
                        aria-label="Width in mm"
                        className="form-control font-mono"
                        value={widthMm}
                        onChange={(e) => setWidthMm(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="input-group input-group-sm">
                      <span className="input-group-text">H</span>
                      <input
                        type="number"
                        min="10"
                        aria-label="Height in mm"
                        className="form-control font-mono"
                        value={heightMm}
                        onChange={(e) => setHeightMm(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mb-3 px-3 py-2 rounded bg-light border small d-flex justify-content-between align-items-center">
                <span className="text-muted">Standard Reference Size:</span>
                <strong className="font-mono text-kpc-slate">{product.dimensions_mm || `${lengthMm} x ${widthMm} x ${heightMm} mm`}</strong>
              </div>
            )}

            {/* 3. Upload Drawing / Sample Photo */}
            <div className="mb-3">
              <label className="form-label small fw-bold text-kpc-slate mb-1">
                3. Upload Drawing or Sample Photo{' '}
                {orderType === 'STANDARD' ? (
                  <span className="fw-normal text-muted">(Optional)</span>
                ) : (
                  <span className="badge bg-kpc-amber text-white ms-1">Recommended</span>
                )}
              </label>
              <input
                type="file"
                multiple
                accept=".pdf,.dwg,.step,.stp,.igs,.iges,.stl,.png,.jpg,.jpeg"
                className={`form-control form-control-sm ${orderType === 'CUSTOM' ? 'border-primary border-2' : ''}`}
                onChange={(e) => {
                  try {
                    setCadError('');
                    setCadFiles(validateCadFiles(e.target.files));
                  } catch (err) {
                    setCadError(err.message);
                    setCadFiles([]);
                    e.target.value = '';
                  }
                }}
              />
              {cadError && <div className="alert alert-danger py-1 px-2 mt-1 mb-0 small">{cadError}</div>}
              <div className="form-text" style={{ fontSize: '0.73rem' }}>
                Max 10 MB/file (.pdf, .dwg, .step, .igs, .stl, .png, .jpg)
              </div>
            </div>

            {/* 4. Notes / Requirements */}
            <div className="mb-3">
              <label className="form-label small fw-bold text-kpc-slate mb-1">
                4. Notes / Requirements
              </label>
              <textarea
                rows="2"
                className="form-control form-control-sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tell us your casting metal, delivery urgency, or any special instructions..."
              ></textarea>
            </div>

            {/* Closed-by-default Collapsible Advanced Foundry Specs */}
            <div className="border rounded mb-3 bg-light">
              <button
                type="button"
                className="btn btn-sm w-100 d-flex justify-content-between align-items-center text-kpc-slate fw-semibold px-3 py-2 text-start"
                onClick={() => setShowAdvancedSpecs((prev) => !prev)}
                aria-expanded={showAdvancedSpecs}
              >
                <span>➕ Advanced Foundry Specs (Optional — Shrinkage, Draft Angle, Core Box, Cloud Link)</span>
                <i className={`bi ${showAdvancedSpecs ? 'bi-chevron-up' : 'bi-chevron-down'}`}></i>
              </button>
              {showAdvancedSpecs && (
                <div className="p-3 border-top bg-white">
                  <div className="row g-2 mb-2">
                    <div className="col-6 col-md-3">
                      <label className="form-label small fw-bold text-kpc-slate mb-1">Casting Metal</label>
                      <select
                        className="form-select form-select-sm"
                        value={castingAlloy}
                        onChange={(e) => setCastingAlloy(e.target.value)}
                      >
                        <option>Grey Cast Iron</option>
                        <option>SG / Ductile Iron</option>
                        <option>Aluminium Alloy</option>
                        <option>Cast Steel</option>
                        <option>Brass / Bronze</option>
                      </select>
                    </div>
                    <div className="col-6 col-md-3">
                      <label className="form-label small fw-bold text-kpc-slate mb-1">Shrinkage</label>
                      <select
                        className="form-select form-select-sm font-mono"
                        value={shrinkage}
                        onChange={(e) => setShrinkage(e.target.value)}
                      >
                        <option value="1.0%">1.0% (CI / Al)</option>
                        <option value="1.5%">1.5% (SG / Brass)</option>
                        <option value="2.0%">2.0% (Steel)</option>
                        <option value="2.5%">2.5% (Mn Steel)</option>
                      </select>
                    </div>
                    <div className="col-6 col-md-3">
                      <label className="form-label small fw-bold text-kpc-slate mb-1">Draft Angle</label>
                      <select
                        className="form-select form-select-sm font-mono"
                        value={draftAngle}
                        onChange={(e) => setDraftAngle(e.target.value)}
                      >
                        <option value="1°">1°</option>
                        <option value="1.5°">1.5°</option>
                        <option value="2°">2°</option>
                        <option value="3°">3°</option>
                      </select>
                    </div>
                    <div className="col-6 col-md-3">
                      <label className="form-label small fw-bold text-kpc-slate mb-1">Core Box Req?</label>
                      <select
                        className="form-select form-select-sm"
                        value={coreBoxRequired ? 'yes' : 'no'}
                        onChange={(e) => setCoreBoxRequired(e.target.value === 'yes')}
                      >
                        <option value="yes">Yes Required</option>
                        <option value="no">No Core Box</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="form-label small text-muted mb-1">
                      Large 3D Assembly (&gt;10 MB)? Paste Google Drive / OneDrive / WeTransfer CAD Link (Optional)
                    </label>
                    <input
                      type="url"
                      className="form-control form-control-sm"
                      value={externalCadUrl}
                      onChange={(e) => setExternalCadUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Action CTAs */}
            <div className="d-grid gap-2">
              <button
                type="submit"
                className="btn btn-kpc-amber btn-lg fw-bold"
                disabled={submitting}
              >
                {submitting
                  ? 'Submitting Pattern Inquiry...'
                  : 'Place Pattern Order Inquiry / Get Official Quote'}
              </button>
              <a
                href={`https://wa.me/919979231737?text=${whatsappText}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-outline-success fw-semibold"
              >
                <i className="bi bi-whatsapp me-2"></i>Discuss This Pattern on WhatsApp
              </a>
            </div>
          </form>
        </div>
      </div>

      {/* Bottom Tabs: Technical Specifications, Manufacturing & QC, Customer Reviews */}
      <div className="kpc-card mt-4 p-4">
        <ul className="nav nav-tabs mb-3">
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${activeTab === 'specs' ? 'active fw-bold text-kpc-slate' : 'text-muted'}`}
              onClick={() => setActiveTab('specs')}
            >
              Full Technical Specifications
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${activeTab === 'process' ? 'active fw-bold text-kpc-slate' : 'text-muted'}`}
              onClick={() => setActiveTab('process')}
            >
              Manufacturing &amp; QC Process
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${activeTab === 'reviews' ? 'active fw-bold text-kpc-slate' : 'text-muted'}`}
              onClick={() => setActiveTab('reviews')}
            >
              Customer Reviews ({product.reviews?.length || 0})
            </button>
          </li>
        </ul>

        {activeTab === 'specs' && (
          <div className="table-responsive">
            <table className="table table-bordered table-sm align-middle mb-0 small">
              <tbody>
                <tr>
                  <th className="bg-light" style={{ width: '28%' }}>SKU / Tooling Reference</th>
                  <td className="font-mono">{product.sku}</td>
                  <th className="bg-light" style={{ width: '25%' }}>Pattern Type</th>
                  <td>{product.pattern_type}</td>
                </tr>
                <tr>
                  <th className="bg-light">Supported Materials</th>
                  <td>Burma Teak, Pine Wood, Aluminium 6061, Cast Iron, Epoxy</td>
                  <th className="bg-light">Reference Dimensions</th>
                  <td className="font-mono">{product.dimensions_mm}</td>
                </tr>
                <tr>
                  <th className="bg-light">Tolerance / CMM Accuracy</th>
                  <td className="font-mono">{product.tolerance_grade}</td>
                  <th className="bg-light">Surface Coating &amp; Finish</th>
                  <td>{product.surface_finish}</td>
                </tr>
                <tr>
                  <th className="bg-light">Primary Foundry Application</th>
                  <td>{product.application}</td>
                  <th className="bg-light">HSN Classification &amp; Tax</th>
                  <td className="font-mono">HSN {product.hsn_code || '8480'} • 18% GST</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'process' && (
          <div className="row g-3 small">
            {[
              { step: '1. CAD/CAM & Layout', desc: 'Shrinkage allowance, parting line split, and runner/riser engineering review.' },
              { step: '2. Wood / CNC Billet Machining', desc: 'Seasoned Burma Teak joinery or 5-Axis VMC Aluminium 6061 / Cast Iron milling.' },
              { step: '3. Core Box & Dowel Assembly', desc: 'Hardened steel locating pins, brass vent plugs, and match-plate alignment.' },
              { step: '4. Putty, Sanding & Pattern Coat', desc: 'Multi-coat foundry pattern enamel for moisture sealing and smooth sand release.' },
              { step: '5. Dimensional QC Inspection', desc: 'Granite surface plate & CMM coordinate verification before customer photo approval.' },
              { step: '6. Ready for Dispatch', desc: 'Protective crating with GST Tax Invoice (HSN 8480) from Odhav GIDC, Ahmedabad.' },
            ].map((item) => (
              <div className="col-md-4" key={item.step}>
                <div className="p-3 border rounded bg-light h-100">
                  <div className="fw-bold text-kpc-slate mb-1">{item.step}</div>
                  <div className="text-muted">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'reviews' && (
          <div>
            {!product.reviews || product.reviews.length === 0 ? (
              <div className="text-muted small py-3">
                No verified reviews yet. Customers who confirm delivery can publish a review from their portal.
              </div>
            ) : (
              <div className="row g-3">
                {product.reviews.map((rev) => (
                  <div className="col-md-6" key={rev.id}>
                    <div className="p-3 border rounded bg-light h-100">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <strong className="small text-kpc-slate">{rev.title}</strong>
                        <span className="text-kpc-amber font-mono small">{'★'.repeat(rev.rating)}</span>
                      </div>
                      <p className="small text-muted mb-1">{rev.comment}</p>
                      <small className="text-muted font-mono">— Verified Buyer ({rev.customer_name})</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lightbox Image Zoom Modal */}
      {zoomModal && (
        <div
          className="modal d-block"
          style={{ backgroundColor: 'rgba(11, 19, 43, 0.9)' }}
          onClick={() => setZoomModal(false)}
        >
          <div className="modal-dialog modal-xl modal-dialog-centered" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content bg-dark text-white border-secondary">
              <div className="modal-header border-secondary py-2">
                <h6 className="modal-title fw-bold mb-0">{product.name} ({product.sku})</h6>
                <button type="button" className="btn-close btn-close-white" onClick={() => setZoomModal(false)}></button>
              </div>
              <div className="modal-body text-center p-3">
                <img
                  src={activeImg}
                  alt={product.name}
                  className="img-fluid rounded"
                  style={{ maxHeight: '78vh', objectFit: 'contain' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
