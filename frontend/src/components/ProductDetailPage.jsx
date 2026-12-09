import React, { useEffect, useState } from 'react';
import { formatINR } from '../constants';
import { apiFetch } from '../services/api';

export default function ProductDetailPage({
  productId,
  initialProduct,
  user,
  refreshTrigger,
  onBack,
  onBuyNow,
  onAddToCart,
  onRequestCustomQuote,
  onOpenAuth,
  notifyToast,
}) {
  const [product, setProduct] = useState(initialProduct || null);
  const [loading, setLoading] = useState(!initialProduct);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const [quantity, setQuantity] = useState(1);
  const [materialOption, setMaterialOption] = useState('');
  const [remarks, setRemarks] = useState('');
  const [bottomTab, setBottomTab] = useState('specs'); // 'specs' | 'qc' | 'reviews'

  const [reviewForm, setReviewForm] = useState({ rating: 5, title: '', comment: '' });
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadProduct = async () => {
    try {
      const data = await apiFetch(`/api/catalogue/products/${productId}`);
      setProduct(data);
      setMaterialOption((prev) => prev || data.material || 'Standard Grade');
    } catch {
      // keep initialProduct if available
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActivePhotoIdx(0);
    setLightboxOpen(false);
    setQuantity(initialProduct?.min_order_qty || 1);
    setMaterialOption(initialProduct?.material || '');
    setRemarks('');
    loadProduct();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [productId, refreshTrigger]);

  if (loading && !product) {
    return (
      <div className="container py-5 text-center">
        <div className="spinner-border text-kpc-cobalt" role="status"></div>
        <div className="small text-muted mt-2">Loading technical specifications...</div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="container py-5">
        <div className="kpc-card p-5 text-center">
          <h4 className="fw-bold text-kpc-slate">Product Not Found</h4>
          <p className="text-muted small">The requested tooling item could not be loaded.</p>
          <button type="button" className="btn btn-kpc-cobalt" onClick={onBack}>
            ← Back to Products
          </button>
        </div>
      </div>
    );
  }

  const images =
    product.images && product.images.length > 0
      ? product.images
      : [{ id: 0, image_url: product.image_url, alt_text: product.name }];
  const currentImg = images[activePhotoIdx] || images[0];

  const unitPrice = Number(product.base_price_inr || 0);
  const gstPerUnit = Math.round(unitPrice * 0.18);
  const lineSubtotal = unitPrice * quantity;
  const lineTotalWithGst = Math.round(lineSubtotal * 1.18);

  const materialChoices = Array.from(
    new Set([
      product.material,
      `${product.material} + Epoxy Pattern Coat`,
      `${product.material} + CMM Verified Finish`,
      'Aluminium 6061-T6 (CNC Metallic)',
      'Seasoned Burma Teak Wood',
      'SG Iron / Cast Iron Heavy Duty',
    ].filter(Boolean))
  );

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth?.('CUSTOMER', 'Sign in to publish a verified customer review.');
      return;
    }
    setSubmittingReview(true);
    try {
      await apiFetch('/api/catalogue/reviews', {
        method: 'POST',
        body: JSON.stringify({
          product_id: product.id,
          rating: Number(reviewForm.rating),
          title: reviewForm.title.trim(),
          comment: reviewForm.comment.trim(),
        }),
      });
      setReviewForm({ rating: 5, title: '', comment: '' });
      notifyToast?.('Review published successfully', 'success');
      await loadProduct();
    } catch (err) {
      notifyToast?.(err.message || 'Could not submit review', 'danger');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="container py-4">
      {/* Breadcrumb + Back button */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 pb-2 border-bottom">
        <nav aria-label="breadcrumb">
          <ol className="breadcrumb mb-0 small">
            <li className="breadcrumb-item">
              <button type="button" className="btn btn-link p-0 small text-decoration-none" onClick={onBack}>
                Home
              </button>
            </li>
            <li className="breadcrumb-item">
              <button type="button" className="btn btn-link p-0 small text-decoration-none" onClick={onBack}>
                {product.category_name || 'Pattern Solutions'}
              </button>
            </li>
            <li className="breadcrumb-item active fw-semibold text-kpc-slate" aria-current="page">
              {product.name}
            </li>
          </ol>
        </nav>
        <button type="button" className="btn btn-sm btn-outline-kpc-slate fw-semibold" onClick={onBack}>
          <i className="bi bi-arrow-left me-1"></i>Back to Products
        </button>
      </div>

      {/* Main 2-Column Amazon/Flipkart Product Hero */}
      <div className="row g-4 mb-5">
        {/* Left: Zoomable Image Gallery */}
        <div className="col-lg-6">
          <div className="kpc-card p-3 bg-white">
            <div
              className="position-relative rounded overflow-hidden border bg-light"
              style={{ cursor: 'zoom-in', aspectRatio: '4 / 3' }}
              onClick={() => setLightboxOpen(true)}
              title="Click to zoom high-resolution photo"
            >
              <img
                src={currentImg?.image_url || product.image_url}
                alt={currentImg?.alt_text || product.name}
                className="w-100 h-100"
                style={{ objectFit: 'contain', background: '#F8FAFC' }}
              />
              <span className="position-absolute bottom-0 end-0 m-2 badge bg-dark bg-opacity-75 font-mono">
                <i className="bi bi-zoom-in me-1"></i>Click to Zoom
              </span>
            </div>

            {images.length > 0 && (
              <div className="d-flex flex-wrap gap-2 mt-3">
                {images.map((img, idx) => (
                  <button
                    key={img.id || idx}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`p-1 rounded border bg-white ${
                      idx === activePhotoIdx ? 'border-2 border-primary shadow-sm' : 'opacity-75'
                    }`}
                    style={{ width: '78px', height: '62px' }}
                  >
                    <img
                      src={img.image_url}
                      alt={img.alt_text || `View ${idx + 1}`}
                      className="w-100 h-100 rounded"
                      style={{ objectFit: 'cover' }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Pricing, Options, Buy Now & Add to Cart */}
        <div className="col-lg-6">
          <div className="kpc-card p-4 bg-white h-100 d-flex flex-column">
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <span className="badge bg-kpc-slate font-mono">{product.sku}</span>
              <span className="badge bg-light text-kpc-cobalt border font-mono">
                {product.category_name || product.pattern_type}
              </span>
              <span className="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 font-mono">
                <i className="bi bi-patch-check-fill me-1"></i>
                {product.avg_rating || '5.0'} ★ ({product.review_count || 0} Verified Reviews)
              </span>
            </div>

            <h2 className="fw-bold text-kpc-slate mb-2">{product.name}</h2>
            <p className="text-muted small mb-3">{product.description}</p>

            {/* Clear INR Price + GST Box */}
            <div className="p-3 rounded-3 bg-light border mb-3">
              <div className="d-flex flex-wrap align-items-baseline gap-2">
                <span className="fs-2 fw-bold text-kpc-slate font-mono">
                  {formatINR(unitPrice)}
                </span>
                <span className="small text-muted fw-semibold">+ 18% GST ({formatINR(gstPerUnit)})</span>
              </div>
              <div className="small text-muted mt-1">
                Total Incl. GST: <strong className="text-kpc-slate font-mono">{formatINR(unitPrice + gstPerUnit)}</strong> / unit
                <span className="mx-2">|</span>
                HSN: <strong className="font-mono">{product.hsn_code}</strong>
              </div>
              <div className="d-flex flex-wrap gap-2 mt-2">
                <span className="badge bg-success text-white font-mono">
                  <i className="bi bi-check-circle me-1"></i>Ready to Fabricate • Dispatch in {product.lead_time_days} Days
                </span>
                <span className="badge bg-white text-kpc-slate border font-mono">
                  Tolerance: {product.tolerance_grade}
                </span>
              </div>
            </div>

            {/* Selectable Quantity, Material Option, Remarks */}
            <div className="row g-3 mb-4">
              <div className="col-sm-4">
                <label className="form-label small fw-bold text-kpc-slate mb-1">Quantity</label>
                <div className="input-group">
                  <button
                    type="button"
                    className="btn btn-outline-secondary fw-bold"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    className="form-control text-center fw-bold font-mono"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  />
                  <button
                    type="button"
                    className="btn btn-outline-secondary fw-bold"
                    onClick={() => setQuantity((q) => Math.min(500, q + 1))}
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="col-sm-8">
                <label className="form-label small fw-bold text-kpc-slate mb-1">Material / Surface Finish Option</label>
                <select
                  className="form-select"
                  value={materialOption || product.material}
                  onChange={(e) => setMaterialOption(e.target.value)}
                >
                  {materialChoices.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-12">
                <label className="form-label small fw-bold text-kpc-slate mb-1">
                  Order Note / Size Remark <span className="text-muted fw-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g., Casting alloy GG25, 1.0% shrinkage allowance, standard dowel pin alignment"
                />
              </div>
            </div>

            {/* Selected Qty Live Total */}
            <div className="d-flex justify-content-between align-items-center small px-2 py-2 bg-white border-top border-bottom mb-3">
              <span className="text-muted">Order Subtotal ({quantity} × {formatINR(unitPrice)}):</span>
              <span className="fw-bold text-kpc-slate font-mono">
                {formatINR(lineSubtotal)} <small className="text-muted fw-normal">({formatINR(lineTotalWithGst)} incl. GST)</small>
              </span>
            </div>

            {/* Primary CTA Buttons (Amazon / Flipkart Style) */}
            <div className="d-grid gap-2 mt-auto">
              <div className="row g-2">
                <div className="col-sm-6">
                  <button
                    type="button"
                    className="btn btn-kpc-amber btn-lg w-100 fw-bold"
                    onClick={() =>
                      onBuyNow?.({
                        product,
                        quantity,
                        material_option: materialOption || product.material,
                        remarks,
                      })
                    }
                  >
                    <i className="bi bi-lightning-charge-fill me-1"></i>Buy Now
                  </button>
                </div>
                <div className="col-sm-6">
                  <button
                    type="button"
                    className="btn btn-kpc-cobalt btn-lg w-100 fw-bold"
                    onClick={() =>
                      onAddToCart?.({
                        product,
                        quantity,
                        material_option: materialOption || product.material,
                        remarks,
                      })
                    }
                  >
                    <i className="bi bi-cart-plus-fill me-1"></i>Add to Cart
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-outline-kpc-slate w-100 fw-semibold mt-1"
                onClick={() => onRequestCustomQuote?.(product)}
              >
                <i className="bi bi-rulers me-2"></i>Need Custom Dimensions? Upload CAD for Custom Quote
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Tabs: Full Specs | Manufacturing & QC | Customer Reviews */}
      <div className="kpc-card p-4 bg-white">
        <ul className="nav nav-pills kpc-nav-pills mb-4 border-bottom pb-3 gap-2">
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${bottomTab === 'specs' ? 'active' : ''}`}
              onClick={() => setBottomTab('specs')}
            >
              <i className="bi bi-table me-1"></i>Full Technical Specifications
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${bottomTab === 'qc' ? 'active' : ''}`}
              onClick={() => setBottomTab('qc')}
            >
              <i className="bi bi-shield-check me-1"></i>Manufacturing &amp; QC Process
            </button>
          </li>
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link ${bottomTab === 'reviews' ? 'active' : ''}`}
              onClick={() => setBottomTab('reviews')}
            >
              <i className="bi bi-star-fill me-1"></i>Customer Reviews ({product.reviews?.length || 0})
            </button>
          </li>
        </ul>

        {bottomTab === 'specs' && (
          <div className="row g-4">
            <div className="col-lg-7">
              <div className="table-responsive">
                <table className="table table-bordered table-sm align-middle small mb-0">
                  <tbody>
                    <tr><th className="bg-light w-35">SKU Code</th><td className="font-mono">{product.sku}</td></tr>
                    <tr><th className="bg-light">Category</th><td>{product.category_name}</td></tr>
                    <tr><th className="bg-light">Pattern Configuration</th><td>{product.pattern_type}</td></tr>
                    <tr><th className="bg-light">Primary Material</th><td>{product.material}</td></tr>
                    <tr><th className="bg-light">Standard Envelope Size</th><td className="font-mono">{product.dimensions_mm}</td></tr>
                    <tr><th className="bg-light">CMM Tolerance Grade</th><td className="font-mono">{product.tolerance_grade}</td></tr>
                    <tr><th className="bg-light">Surface Coating &amp; Finish</th><td>{product.surface_finish}</td></tr>
                    <tr><th className="bg-light">Foundry Application</th><td>{product.application}</td></tr>
                    <tr><th className="bg-light">Typical Lead Time</th><td className="font-mono">{product.lead_time_days} Days</td></tr>
                    <tr><th className="bg-light">HSN Code / GST</th><td className="font-mono">{product.hsn_code} (18% GST)</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div className="col-lg-5">
              <div className="p-3 rounded-3 bg-light border h-100">
                <h6 className="fw-bold text-kpc-slate mb-2">Engineering Highlights</h6>
                <p className="small text-muted mb-3">{product.description}</p>
                <ul className="small text-muted mb-0 ps-3 d-grid gap-1">
                  <li>Prepared with foundry shrinkage &amp; machining allowances verified before cutting.</li>
                  <li>Supplied with dowel pins, lifting plates, and parting line colour coding (IS standard).</li>
                  <li>Eligible for B2B GST Tax Invoice input credit (HSN 8480).</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {bottomTab === 'qc' && (
          <div className="row g-3">
            {[
              ['01. CAD/CAM & Allowance Check', 'Verification of draft angles, parting planes, core prints, and grey/SG/steel shrinkage before toolpath generation.'],
              ['02. 5-Axis VMC / Seasoned Teak Shop', 'Machined from certified billet stock or seasoned timber for warp-free dimensional stability across pouring runs.'],
              ['03. CMM & Blue-Matching Inspection', 'Key bore concentricity, cope-drag registration, and critical tolerances verified within ±0.05 mm specification.'],
              ['04. Epoxy Coating & Insured Dispatch', 'Multi-coat moisture-resistant epoxy sealing and industrial crating from L/564, G.I.D.C. Estate, Odhav, Ahmedabad.'],
            ].map(([title, desc]) => (
              <div key={title} className="col-md-6">
                <div className="p-3 rounded-3 border bg-light h-100">
                  <div className="fw-bold text-kpc-slate small mb-1">{title}</div>
                  <div className="small text-muted">{desc}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {bottomTab === 'reviews' && (
          <div className="row g-4">
            <div className="col-lg-7">
              <h6 className="fw-bold text-kpc-slate mb-3">Buyer Feedback &amp; Inspection Ratings</h6>
              {(!product.reviews || product.reviews.length === 0) ? (
                <div className="p-4 bg-light rounded border text-center small text-muted">
                  No buyer reviews posted for this pattern yet. Be the first foundry customer to share your feedback!
                </div>
              ) : (
                <div className="d-grid gap-3">
                  {product.reviews.map((rev) => (
                    <div key={rev.id} className="p-3 rounded border bg-light">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <strong className="text-kpc-slate small">{rev.title}</strong>
                        <span className="badge bg-kpc-amber font-mono">{rev.rating} ★</span>
                      </div>
                      <p className="small text-muted mb-1">{rev.comment}</p>
                      <small className="text-muted font-mono" style={{ fontSize: '0.72rem' }}>
                        By {rev.author} • Verified Buyer
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="col-lg-5">
              <div className="p-3 rounded border bg-light">
                <h6 className="fw-bold text-kpc-slate mb-2">Write a Review</h6>
                {!user ? (
                  <div>
                    <p className="small text-muted mb-2">Sign in with your Customer account to post a verified rating.</p>
                    <button
                      type="button"
                      className="btn btn-sm btn-kpc-cobalt"
                      onClick={() => onOpenAuth?.('CUSTOMER', 'Sign in to post a review for this tooling item.')}
                    >
                      Sign In to Review
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleReviewSubmit} className="d-grid gap-2">
                    <div>
                      <label className="form-label small fw-semibold mb-1">Star Rating</label>
                      <select
                        className="form-select form-select-sm"
                        value={reviewForm.rating}
                        onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
                      >
                        <option value={5}>5 ★ — Excellent Precision</option>
                        <option value={4}>4 ★ — Very Good Quality</option>
                        <option value={3}>3 ★ — Good / Acceptable</option>
                        <option value={2}>2 ★ — Needs Improvement</option>
                        <option value={1}>1 ★ — Unsatisfactory</option>
                      </select>
                    </div>
                    <div>
                      <label className="form-label small fw-semibold mb-1">Headline</label>
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        placeholder="e.g., Smooth parting line and zero core flash"
                        value={reviewForm.title}
                        onChange={(e) => setReviewForm({ ...reviewForm, title: e.target.value })}
                        minLength={2}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label small fw-semibold mb-1">Detailed Review</label>
                      <textarea
                        rows={3}
                        className="form-control form-control-sm"
                        placeholder="Share casting performance, dimensional accuracy, or delivery experience..."
                        value={reviewForm.comment}
                        onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                        minLength={3}
                        required
                      ></textarea>
                    </div>
                    <button type="submit" disabled={submittingReview} className="btn btn-sm btn-kpc-navy fw-semibold">
                      {submittingReview ? 'Submitting...' : 'Submit Review'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* High-Res Photo Zoom Lightbox */}
      {lightboxOpen && (
        <div
          className="modal d-block"
          style={{ backgroundColor: 'rgba(11, 19, 43, 0.92)', zIndex: 1070 }}
          onClick={() => setLightboxOpen(false)}
        >
          <div className="modal-dialog modal-xl modal-dialog-centered" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content bg-kpc-slate text-white border-0 shadow-lg">
              <div className="modal-header border-secondary">
                <h6 className="modal-title mb-0">
                  {product.name} — {currentImg?.alt_text || 'High-Resolution Inspection'}
                </h6>
                <button type="button" className="btn-close btn-close-white" onClick={() => setLightboxOpen(false)}></button>
              </div>
              <div className="modal-body text-center p-3">
                <img
                  src={currentImg?.image_url || product.image_url}
                  alt={product.name}
                  className="img-fluid rounded"
                  style={{ maxHeight: '75vh', objectFit: 'contain' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
