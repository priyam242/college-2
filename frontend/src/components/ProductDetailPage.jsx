import React, { useEffect, useRef, useState } from 'react';
import { KPC_BRAND, formatINR } from '../constants';
import { validateCadFiles } from '../utils/imageCompressor';
import { findFirstFieldError, validateHttpUrl, validateNumberRange } from '../utils/validators';
import FieldErrorBubble from './FieldErrorBubble';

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

function buildMaterialOptions(product) {
  const fromAdmin = Array.isArray(product?.supported_materials_list) && product.supported_materials_list.length > 0
    ? product.supported_materials_list
    : String(product?.supported_materials || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  if (fromAdmin.length > 0) return Array.from(new Set(fromAdmin));
  const defaults = [
    product?.material,
    'Seasoned Burma Teak Wood',
    'Pine / Hardwood',
    'CNC Aluminium 6061',
    'Cast Iron / SG Iron',
    'Epoxy / Resin',
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(defaults));
}

const ALLOY_SHRINKAGE_MAP = {
  'Grey Cast Iron': '1.0%',
  'SG / Ductile Iron': '1.2%',
  'Aluminium Alloy': '1.3%',
  'Cast Steel': '2.0%',
  'Bronze / Gunmetal': '1.5%',
};

function normalizeWhatsappDigits(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10 && /^[6-9]/.test(d)) d = `91${d}`;
  return d;
}

function defaultMaterialOption(product) {
  const opts = buildMaterialOptions(product);
  return opts[0] || 'Seasoned Burma Teak Wood';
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

  const materialOptions = buildMaterialOptions(product);
  const dims = parseDimensions(product.dimensions_mm);
  const [orderType, setOrderType] = useState('STANDARD');
  const [materialPref, setMaterialPref] = useState(() => defaultMaterialOption(product));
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
  const [fieldErrors, setFieldErrors] = useState({});
  const [showAdvancedSpecs, setShowAdvancedSpecs] = useState(false);
  const orderFormRef = useRef(null);

  useEffect(() => {
    setActivePhotoIdx(0);
    const parsed = parseDimensions(product.dimensions_mm);
    setOrderType('STANDARD');
    setMaterialPref(defaultMaterialOption(product));
    setLengthMm(parsed.length_mm);
    setWidthMm(parsed.width_mm);
    setHeightMm(parsed.height_mm);
    setQuantity(product.min_order_qty || 1);
    setCadFiles([]);
    setExternalCadUrl('');
    setCadError('');
    setFieldErrors({});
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
  const gstRate = Number(companyInfo?.gst_rate_percent ?? 18);
  const productHsn = product.hsn_code || companyInfo?.hsn_code || '8480';
  const whatsappDigits = normalizeWhatsappDigits(companyInfo?.whatsapp_number ?? '919979231737');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const minQty = product.min_order_qty || 1;
    const checks = [
      {
        field: 'materialPref',
        error: !materialPref || !materialPref.trim() ? 'Please select a pattern material.' : null,
      },
      {
        field: 'quantity',
        error: validateNumberRange(quantity, 'Quantity (Sets)', { min: minQty, max: 1000 }),
      },
    ];
    if (orderType === 'CUSTOM') {
      checks.push(
        { field: 'lengthMm', error: validateNumberRange(lengthMm, 'Length (mm)', { min: 10, max: 10000 }) },
        { field: 'widthMm', error: validateNumberRange(widthMm, 'Width (mm)', { min: 10, max: 10000 }) },
        { field: 'heightMm', error: validateNumberRange(heightMm, 'Height (mm)', { min: 10, max: 10000 }) },
        { field: 'externalCadUrl', error: validateHttpUrl(externalCadUrl, false, 'External Cloud CAD URL') }
      );
    }
    const firstErr = findFirstFieldError(checks, orderFormRef);
    if (firstErr) {
      if (firstErr.field === 'externalCadUrl' && !showAdvancedSpecs) {
        setShowAdvancedSpecs(true);
        setTimeout(() => orderFormRef.current?.querySelector?.('[data-field="externalCadUrl"]')?.focus(), 50);
      }
      setFieldErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setFieldErrors({});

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

            {/* Quick Reference Tags */}
            <div className="mt-3 p-3 bg-light rounded border small">
              <div className="fw-bold text-kpc-slate mb-1">
                <i className="bi bi-check2-circle text-kpc-cobalt me-1"></i>Surface Finish &amp; Application
              </div>
              <div className="text-muted mb-1">{product.surface_finish || 'Foundry Release Pattern Coat'}</div>
              <div className="font-mono text-kpc-slate" style={{ fontSize: '0.76rem' }}>
                <strong>Typical Castings:</strong> {product.application}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Clean Key Specs + Logical Standard vs Custom Order Configuration */}
        <div className="col-lg-7">
          <form ref={orderFormRef} noValidate onSubmit={handleSubmit} className="kpc-card p-4">
            <div className="border-bottom pb-3 mb-3">
              <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                {product.category_name && (
                  <span className="badge bg-kpc-slate font-mono">{product.category_name}</span>
                )}
                <span className="badge bg-light text-kpc-slate border font-mono">{product.sku}</span>
              </div>
              <h2 className="h4 fw-bold text-kpc-slate mb-1">{product.name}</h2>
              <p className="text-muted small mb-3" style={{ lineHeight: 1.55 }}>
                {product.description || product.application}
              </p>

              {/* Clean 4-Tile Key Spec Summary Grid */}
              <div className="row g-2 small">
                <div className="col-6 col-md-3">
                  <div className="p-2 rounded bg-light border h-100">
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Standard Dimensions</div>
                    <div className="fw-bold text-kpc-slate font-mono" style={{ fontSize: '0.78rem' }}>
                      {product.dimensions_mm || `${lengthMm} x ${widthMm} x ${heightMm} mm`}
                    </div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="p-2 rounded bg-light border h-100">
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Build Accuracy</div>
                    <div className="fw-bold text-kpc-cobalt font-mono" style={{ fontSize: '0.78rem' }}>
                      {product.tolerance_grade || '±0.05 mm'}
                    </div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="p-2 rounded bg-light border h-100">
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Dispatch Lead Time</div>
                    <div className="fw-bold text-kpc-slate font-mono" style={{ fontSize: '0.78rem' }}>
                      {product.lead_time_days} Working Days
                    </div>
                  </div>
                </div>
                <div className="col-6 col-md-3">
                  <div className="p-2 rounded bg-light border h-100">
                    <div className="text-muted" style={{ fontSize: '0.7rem' }}>Price / Billing</div>
                    <div className="fw-bold text-kpc-slate font-mono" style={{ fontSize: '0.78rem' }}>
                      {orderType === 'CUSTOM'
                        ? 'Official GST Quote'
                        : showIndicativePrice
                        ? `${formatINR(product.base_price_inr)} + ${gstRate}% GST`
                        : `GST Quote (HSN ${productHsn})`}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 1. Order Type */}
            <div className="mb-3">
              <label className="form-label small fw-bold text-kpc-slate mb-1">
                1. Pattern Order Mode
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
                      setCadFiles([]);
                      setCadError('');
                      setNotes('');
                      setShowAdvancedSpecs(false);
                    }}
                  >
                    <div className="fw-semibold">Standard Pattern (As Shown)</div>
                    <div style={{ fontSize: '0.72rem', opacity: 0.85 }}>Reference geometry &amp; finish ready for order</div>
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
                    <div className="fw-semibold">Custom Size / My Drawing</div>
                    <div style={{ fontSize: '0.72rem', opacity: 0.85 }}>Custom L&times;W&times;H dimensions or CAD upload</div>
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Material & Quantity Stepper */}
            <div className="row g-3 mb-3 align-items-end">
              <div className="col-md-8 kpc-field-wrap">
                <label className="form-label small fw-bold text-kpc-slate mb-1">2. Pattern Material</label>
                <select
                  data-field="materialPref"
                  className={`form-select form-select-sm ${fieldErrors.materialPref ? 'is-invalid' : ''}`}
                  value={materialPref}
                  onChange={(e) => {
                    setMaterialPref(e.target.value);
                    if (fieldErrors.materialPref) setFieldErrors({});
                  }}
                >
                  {materialOptions.map((mat) => (
                    <option key={mat} value={mat}>{mat}</option>
                  ))}
                </select>
                <FieldErrorBubble message={fieldErrors.materialPref} />
              </div>
              <div className="col-md-4 kpc-field-wrap">
                <label className="form-label small fw-bold text-kpc-slate mb-1">Quantity (Sets)</label>
                <div className="input-group input-group-sm">
                  <button
                    type="button"
                    className="btn btn-outline-secondary px-2"
                    aria-label="Decrease Quantity"
                    onClick={() => {
                      setQuantity((q) => Math.max(1, Number(q || 1) - 1));
                      if (fieldErrors.quantity) setFieldErrors({});
                    }}
                  >
                    &minus;
                  </button>
                  <input
                    data-field="quantity"
                    type="number"
                    min={1}
                    max={500}
                    className={`form-control text-center font-mono ${fieldErrors.quantity ? 'is-invalid' : ''}`}
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      if (fieldErrors.quantity) setFieldErrors({});
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary px-2"
                    aria-label="Increase Quantity"
                    onClick={() => {
                      setQuantity((q) => Math.min(500, Number(q || 1) + 1));
                      if (fieldErrors.quantity) setFieldErrors({});
                    }}
                  >
                    +
                  </button>
                </div>
                <FieldErrorBubble message={fieldErrors.quantity} />
              </div>
            </div>

            {/* 3. Custom Size, CAD Drawing & Notes — Shown ONLY when Custom Size / My Drawing is selected */}
            {orderType === 'CUSTOM' && (
              <div className="border rounded-3 p-3 bg-light mb-3" data-testid="custom-size-section">
                <div className="mb-3">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                    <label className="form-label small fw-bold text-kpc-slate mb-0">
                      3. Required Dimensions (mm) &mdash; Length &times; Width &times; Height
                    </label>
                    <span className="badge bg-info bg-opacity-10 text-kpc-cobalt border font-mono" style={{ fontSize: '0.68rem' }}>
                      Custom L&times;W&times;H
                    </span>
                  </div>
                  <div className="row g-2">
                    <div className="col-4 kpc-field-wrap">
                      <div className="input-group input-group-sm">
                        <span className="input-group-text">L</span>
                        <input
                          data-field="lengthMm"
                          type="number"
                          min="10"
                          aria-label="Length in mm"
                          className={`form-control font-mono bg-white ${fieldErrors.lengthMm ? 'is-invalid' : ''}`}
                          value={lengthMm}
                          onChange={(e) => {
                            setLengthMm(e.target.value);
                            if (fieldErrors.lengthMm) setFieldErrors({});
                          }}
                          required
                        />
                      </div>
                      <FieldErrorBubble message={fieldErrors.lengthMm} />
                    </div>
                    <div className="col-4 kpc-field-wrap">
                      <div className="input-group input-group-sm">
                        <span className="input-group-text">W</span>
                        <input
                          data-field="widthMm"
                          type="number"
                          min="10"
                          aria-label="Width in mm"
                          className={`form-control font-mono bg-white ${fieldErrors.widthMm ? 'is-invalid' : ''}`}
                          value={widthMm}
                          onChange={(e) => {
                            setWidthMm(e.target.value);
                            if (fieldErrors.widthMm) setFieldErrors({});
                          }}
                          required
                        />
                      </div>
                      <FieldErrorBubble message={fieldErrors.widthMm} />
                    </div>
                    <div className="col-4 kpc-field-wrap">
                      <div className="input-group input-group-sm">
                        <span className="input-group-text">H</span>
                        <input
                          data-field="heightMm"
                          type="number"
                          min="10"
                          aria-label="Height in mm"
                          className={`form-control font-mono bg-white ${fieldErrors.heightMm ? 'is-invalid' : ''}`}
                          value={heightMm}
                          onChange={(e) => {
                            setHeightMm(e.target.value);
                            if (fieldErrors.heightMm) setFieldErrors({});
                          }}
                          required
                        />
                      </div>
                      <FieldErrorBubble message={fieldErrors.heightMm} />
                    </div>
                  </div>
                </div>

                <div className="mb-3">
                  <label className="form-label small fw-bold text-kpc-slate mb-1">
                    4. Upload Your 2D/3D Drawing or Sample Photo{' '}
                    <span className="badge bg-kpc-amber text-white ms-1">Recommended</span>
                  </label>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.dwg,.step,.stp,.igs,.iges,.stl,.png,.jpg,.jpeg"
                    className="form-control form-control-sm border-primary bg-white"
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

                <div className="mb-3">
                  <label className="form-label small fw-bold text-kpc-slate mb-1">
                    5. Custom Requirements / Notes
                  </label>
                  <textarea
                    rows="2"
                    className="form-control form-control-sm bg-white"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Specify casting metal, delivery urgency, or machining instructions..."
                  ></textarea>
                </div>

                <div className="border rounded bg-white">
                  <button
                    type="button"
                    className="btn btn-sm w-100 d-flex justify-content-between align-items-center text-kpc-slate fw-semibold px-3 py-2 text-start"
                    onClick={() => setShowAdvancedSpecs((prev) => !prev)}
                    aria-expanded={showAdvancedSpecs}
                  >
                    <span>Advanced Foundry Specs (Casting Alloy, Shrinkage, Core Box, Cloud Link)</span>
                    <i className={`bi ${showAdvancedSpecs ? 'bi-chevron-up' : 'bi-chevron-down'}`}></i>
                  </button>
                  {showAdvancedSpecs && (
                    <div className="p-3 border-top">
                      <div className="row g-2 mb-2">
                        <div className="col-6 col-md-3">
                          <label className="form-label small fw-bold text-kpc-slate mb-1">Casting Metal</label>
                          <select
                            className="form-select form-select-sm"
                            value={castingAlloy}
                            onChange={(e) => {
                              const nextAlloy = e.target.value;
                              setCastingAlloy(nextAlloy);
                              if (ALLOY_SHRINKAGE_MAP[nextAlloy]) {
                                setShrinkage(ALLOY_SHRINKAGE_MAP[nextAlloy]);
                              }
                            }}
                          >
                            <option>Grey Cast Iron</option>
                            <option>SG / Ductile Iron</option>
                            <option>Aluminium Alloy</option>
                            <option>Cast Steel</option>
                            <option>Bronze / Gunmetal</option>
                          </select>
                        </div>
                        <div className="col-6 col-md-3">
                          <label className="form-label small fw-bold text-kpc-slate mb-1">Shrinkage</label>
                          <select
                            className="form-select form-select-sm font-mono"
                            value={shrinkage}
                            onChange={(e) => setShrinkage(e.target.value)}
                          >
                            <option value="1.0%">1.0% (Grey CI)</option>
                            <option value="1.2%">1.2% (SG Iron)</option>
                            <option value="1.3%">1.3% (Aluminium)</option>
                            <option value="1.5%">1.5% (Bronze / Gunmetal)</option>
                            <option value="2.0%">2.0% (Cast Steel)</option>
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
                      <div className="kpc-field-wrap">
                        <label className="form-label small text-muted mb-1">
                          Large 3D Assembly (&gt;10 MB)? Paste Google Drive / OneDrive / WeTransfer CAD Link (Optional)
                        </label>
                        <input
                          data-field="externalCadUrl"
                          type="url"
                          className={`form-control form-control-sm ${fieldErrors.externalCadUrl ? 'is-invalid' : ''}`}
                          value={externalCadUrl}
                          onChange={(e) => {
                            setExternalCadUrl(e.target.value);
                            if (fieldErrors.externalCadUrl) setFieldErrors({});
                          }}
                          placeholder="https://drive.google.com/..."
                        />
                        <FieldErrorBubble message={fieldErrors.externalCadUrl} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Action CTAs */}
            <div className="d-grid gap-2">
              <button
                type="submit"
                className="btn btn-kpc-amber btn-lg fw-bold"
                disabled={submitting}
              >
                {submitting
                  ? 'Submitting Pattern Inquiry...'
                  : 'Request Official Quote / Order Pattern'}
              </button>
              {whatsappDigits && (
                <a
                  href={`https://wa.me/${whatsappDigits}?text=${whatsappText}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline-success fw-semibold"
                >
                  <i className="bi bi-whatsapp me-2"></i>Discuss This Pattern on WhatsApp
                </a>
              )}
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
