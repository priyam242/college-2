import React, { useState } from 'react';
import { apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile } from '../utils/imageCompressor';
import KPCLogo from './KPCLogo';

const PORTFOLIO_CATEGORIES = ['Wooden Tooling', 'Metallic CNC', 'Core Boxes', 'Quality Inspection'];

export default function AdminMediaHub({
  mediaAssets,
  products,
  companyInfo,
  onRefresh,
  onFeedback,
  onUploadCompanyMedia,
  onDeleteCompanyMedia,
  onUploadProductPhotos,
  onSetPrimaryPhoto,
  onDeleteProductPhoto,
  onOpenProductPhotoModal,
}) {
  const [busyId, setBusyId] = useState(null);
  const [editingAsset, setEditingAsset] = useState(null);
  const [portfolioCatFilter, setPortfolioCatFilter] = useState('All');

  // Upload forms for Infrastructure & Portfolio sections
  const [newInfra, setNewInfra] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: 'Machinery',
    display_order: 1,
    file: null,
  });
  const [newPortfolio, setNewPortfolio] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: 'Wooden Tooling',
    display_order: 1,
    file: null,
  });

  const infraAssets = mediaAssets.filter((m) => m.section_key === 'INFRASTRUCTURE');
  const portfolioAssets = mediaAssets.filter((m) => m.section_key === 'PORTFOLIO_GALLERY');
  const heroAssets = mediaAssets.filter((m) => m.section_key === 'HERO_BANNER');
  const visiblePortfolio =
    portfolioCatFilter === 'All'
      ? portfolioAssets
      : portfolioAssets.filter((m) => (m.category_tag || '').toLowerCase() === portfolioCatFilter.toLowerCase());

  const priceMode = companyInfo?.catalogue_price_mode || 'CUSTOM_QUOTE';

  const handleTogglePriceMode = async (nextMode) => {
    setBusyId('price-mode');
    try {
      await apiFetch('/api/admin/settings/catalogue_price_mode', {
        method: 'PUT',
        body: JSON.stringify({
          value: nextMode,
          description: 'Public catalogue mode: CUSTOM_QUOTE or INDICATIVE_REF',
        }),
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { catalogue_price_mode: nextMode });
      onFeedback(
        nextMode === 'INDICATIVE_REF'
          ? 'Public catalogue set to Indicative Starting Ref pricing.'
          : 'Public catalogue set to Custom B2B Quotation mode.'
      );
      await onRefresh();
    } catch (err) {
      onFeedback(`Setting Error: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateMedia = async (e, sectionKey, formState, resetFn) => {
    e.preventDefault();
    if (!formState.file) {
      onFeedback('Please select an image file (.jpg, .png, .webp, .svg) before uploading.');
      return;
    }
    setBusyId(`create-${sectionKey}`);
    try {
      const compressedFile = await compressImageFile(formState.file);
      const fd = new FormData();
      fd.append('section_key', sectionKey);
      fd.append('title', formState.title);
      fd.append('subtitle_or_spec', formState.subtitle_or_spec || '');
      fd.append('category_tag', formState.category_tag || '');
      fd.append('display_order', String(formState.display_order || 1));
      fd.append('is_active', 'true');
      fd.append('file', compressedFile);
      await apiFetch('/api/media', { method: 'POST', body: fd });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { section_key: sectionKey });
      resetFn();
      onFeedback(`Uploaded new ${sectionKey.replace(/_/g, ' ').toLowerCase()} photo.`);
      await onRefresh();
    } catch (err) {
      onFeedback(`Media Upload Error: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReplaceImage = async (assetId, file) => {
    if (!file) return;
    setBusyId(`replace-${assetId}`);
    try {
      const compressedFile = await compressImageFile(file);
      const fd = new FormData();
      fd.append('file', compressedFile);
      await apiFetch(`/api/media/${assetId}`, { method: 'PUT', body: fd });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { media_id: assetId });
      onFeedback('Replaced media image live.');
      await onRefresh();
    } catch (err) {
      onFeedback(`Replace Error: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (asset) => {
    setBusyId(`toggle-${asset.id}`);
    try {
      await apiFetch(`/api/media/${asset.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !asset.is_active }),
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { media_id: asset.id });
      onFeedback(`${asset.title} ${!asset.is_active ? 'enabled' : 'hidden'} on public site.`);
      await onRefresh();
    } catch (err) {
      onFeedback(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAsset = async (asset) => {
    if (!window.confirm(`Delete "${asset.title}" from ${asset.section_key}?`)) return;
    setBusyId(`del-${asset.id}`);
    try {
      await apiFetch(`/api/media/${asset.id}`, { method: 'DELETE' });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { deleted_media_id: asset.id });
      onFeedback(`Deleted media item "${asset.title}".`);
      await onRefresh();
    } catch (err) {
      onFeedback(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEditModal = async (e) => {
    e.preventDefault();
    if (!editingAsset) return;
    setBusyId(`edit-${editingAsset.id}`);
    try {
      await apiFetch(`/api/media/${editingAsset.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editingAsset.title,
          subtitle_or_spec: editingAsset.subtitle_or_spec || '',
          category_tag: editingAsset.category_tag || '',
          display_order: Number(editingAsset.display_order || 1),
          is_active: Boolean(editingAsset.is_active),
        }),
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { media_id: editingAsset.id });
      setEditingAsset(null);
      onFeedback('Media caption, specs & display order updated.');
      await onRefresh();
    } catch (err) {
      onFeedback(`Update Error: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  };

  const renderSectionAssetCard = (item, allowCategoryTagSelect = false) => (
    <div key={item.id} className="col-md-6 col-xl-4">
      <div className={`border rounded p-2 h-100 d-flex flex-column ${item.is_active ? 'bg-white' : 'bg-light opacity-75'}`}>
        <div className="position-relative mb-2 overflow-hidden rounded border" style={{ aspectRatio: '16 / 10' }}>
          <img src={item.image_url} alt={item.title} className="w-100 h-100" style={{ objectFit: 'cover' }} />
          <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-slate font-mono">
            #{item.display_order} {item.category_tag ? `· ${item.category_tag}` : ''}
          </span>
          <span className={`position-absolute top-0 end-0 m-2 badge font-mono ${item.is_active ? 'bg-success' : 'bg-secondary'}`}>
            {item.is_active ? 'VISIBLE' : 'HIDDEN'}
          </span>
        </div>
        <div className="fw-bold text-kpc-slate small mb-1">{item.title}</div>
        <div className="text-muted font-mono mb-2 flex-grow-1" style={{ fontSize: '0.75rem' }}>
          {item.subtitle_or_spec || 'No specification caption set'}
        </div>
        <div className="d-flex flex-wrap gap-1 pt-2 border-top">
          <label className="btn btn-sm btn-outline-kpc-cobalt py-0 mb-0">
            <i className="bi bi-arrow-repeat me-1"></i>
            {busyId === `replace-${item.id}` ? 'Replacing...' : 'Replace'}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.svg"
              hidden
              onChange={(e) => handleReplaceImage(item.id, e.target.files[0])}
            />
          </label>
          <button
            type="button"
            className="btn btn-sm btn-outline-kpc-slate py-0"
            onClick={() => setEditingAsset({ ...item, allowCategoryTagSelect })}
          >
            <i className="bi bi-pencil me-1"></i>Edit
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0"
            disabled={busyId === `toggle-${item.id}`}
            onClick={() => handleToggleActive(item)}
          >
            {item.is_active ? 'Hide' : 'Show'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger py-0 ms-auto"
            disabled={busyId === `del-${item.id}`}
            onClick={() => handleDeleteAsset(item)}
          >
            <i className="bi bi-trash"></i>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="d-grid gap-4">
      {/* Sub-panel 1: Company Logo, Hero Banner & Public Pricing Display */}
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-3 mb-3">
          <div>
            <span className="badge bg-kpc-cobalt font-mono mb-1">1. BRANDING &amp; HERO BANNER</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Company Logo, Hero Plant Banner &amp; B2B Price Display</h5>
            <small className="text-muted">
              Centralized control for all visuals shown on the public website and navigation bar.
            </small>
          </div>
          <div className="btn-group btn-group-sm" role="group" aria-label="Public catalogue price display mode">
            <button
              type="button"
              className={`btn ${priceMode === 'CUSTOM_QUOTE' ? 'btn-kpc-slate' : 'btn-outline-kpc-slate'}`}
              disabled={busyId === 'price-mode'}
              onClick={() => handleTogglePriceMode('CUSTOM_QUOTE')}
            >
              Custom B2B Quotation
            </button>
            <button
              type="button"
              className={`btn ${priceMode === 'INDICATIVE_REF' ? 'btn-kpc-amber' : 'btn-outline-kpc-slate'}`}
              disabled={busyId === 'price-mode'}
              onClick={() => handleTogglePriceMode('INDICATIVE_REF')}
            >
              Indicative Starting Ref
            </button>
          </div>
        </div>

        <div className="row g-3">
          <div className="col-md-5">
            <div className="border rounded p-3 bg-light h-100 d-flex flex-column justify-content-between">
              <div className="d-flex align-items-center gap-3 mb-3">
                <KPCLogo size={54} customLogoUrl={companyInfo?.logo_url} />
                <div>
                  <div className="fw-bold text-kpc-slate">Company Brand Emblem</div>
                  <div className="small text-muted">Shown in Navbar &amp; Hero Partner card</div>
                </div>
              </div>
              <div className="d-flex gap-2">
                <label className="btn btn-sm btn-kpc-cobalt mb-0">
                  <i className="bi bi-upload me-1"></i>Upload Custom Logo
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg"
                    hidden
                    onChange={(e) => onUploadCompanyMedia('logo', e.target.files[0])}
                  />
                </label>
                {companyInfo?.logo_url && (
                  <button className="btn btn-sm btn-outline-danger" onClick={() => onDeleteCompanyMedia('logo')}>
                    Reset Default
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="col-md-7">
            <div className="border rounded p-3 bg-light h-100">
              <div className="row g-3 align-items-center">
                <div className="col-sm-5">
                  <img
                    src={heroAssets[0]?.image_url || companyInfo?.banner_url || '/images/workshop-hero.jpg'}
                    alt="Hero Workshop Banner"
                    className="w-100 rounded border"
                    style={{ height: '120px', objectFit: 'cover' }}
                  />
                </div>
                <div className="col-sm-7">
                  <div className="fw-bold text-kpc-slate mb-1">Primary Hero Workshop Banner</div>
                  <div className="small text-muted mb-2">
                    Displayed prominently in Section 1 of the public storefront.
                  </div>
                  <div className="d-flex flex-wrap gap-2">
                    <label className="btn btn-sm btn-kpc-cobalt mb-0">
                      <i className="bi bi-image me-1"></i>Replace Hero Banner
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.svg"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (!file) return;
                          if (heroAssets[0]) {
                            handleReplaceImage(heroAssets[0].id, file);
                          }
                          onUploadCompanyMedia('banner', file);
                        }}
                      />
                    </label>
                    {companyInfo?.banner_url && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => onDeleteCompanyMedia('banner')}>
                        Revert Banner
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-panel 2: Product Catalogue Photos */}
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
          <div>
            <span className="badge bg-kpc-slate font-mono mb-1">2. PRODUCT CATALOGUE PHOTOS</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Standard &amp; Custom Pattern Product Images ({products.length})</h5>
          </div>
          <small className="text-muted">Upload, set primary thumbnail, or delete product gallery images directly here.</small>
        </div>

        <div className="row g-3">
          {products.map((p) => (
            <div key={p.id} className="col-md-6 col-xl-4">
              <div className="border rounded p-3 bg-white h-100 d-flex flex-column">
                <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                  <div>
                    <span className="badge bg-kpc-slate font-mono">{p.sku}</span>
                    <div className="fw-bold text-kpc-slate small mt-1">{p.name}</div>
                  </div>
                  <span className="badge bg-light text-kpc-slate border font-mono">
                    {(p.images || []).length} photo(s)
                  </span>
                </div>

                <div className="d-flex gap-2 overflow-auto pb-2 mb-2">
                  {(p.images || []).map((img) => (
                    <div
                      key={img.id}
                      className={`border rounded p-1 flex-shrink-0 ${img.is_primary ? 'border-primary border-2 bg-light' : ''}`}
                      style={{ width: '108px' }}
                    >
                      <img
                        src={img.image_url}
                        alt={img.alt_text || p.name}
                        className="w-100 rounded mb-1"
                        style={{ height: '64px', objectFit: 'cover' }}
                      />
                      <div className="d-flex gap-1">
                        {!img.is_primary ? (
                          <button
                            type="button"
                            className="btn btn-outline-kpc-cobalt py-0 px-1 flex-grow-1"
                            style={{ fontSize: '0.68rem' }}
                            onClick={() => onSetPrimaryPhoto(p.id, img.id)}
                          >
                            Primary
                          </button>
                        ) : (
                          <span className="badge bg-kpc-cobalt flex-grow-1" style={{ fontSize: '0.65rem' }}>
                            Primary
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline-danger py-0 px-1"
                          style={{ fontSize: '0.68rem' }}
                          onClick={() => onDeleteProductPhoto(p.id, img.id)}
                          title="Delete photo"
                        >
                          <i className="bi bi-trash"></i>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="d-flex gap-2 mt-auto pt-2 border-top">
                  <label className="btn btn-sm btn-kpc-cobalt flex-grow-1 mb-0">
                    <i className="bi bi-plus-circle me-1"></i>Add Photo
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.svg"
                      multiple
                      hidden
                      onChange={(e) => onUploadProductPhotos(p.id, e.target.files, (p.images || []).length === 0)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-kpc-slate"
                    onClick={() => onOpenProductPhotoModal(p.id)}
                  >
                    Bulk Manager
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Sub-panel 3: Machinery & Infrastructure Section Photos */}
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
          <div>
            <span className="badge bg-kpc-cobalt font-mono mb-1">3. MACHINERY &amp; INFRASTRUCTURE</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Shop-Floor Bays &amp; CMM Metrology Photos ({infraAssets.length})</h5>
          </div>
        </div>

        <form
          onSubmit={(e) =>
            handleCreateMedia(e, 'INFRASTRUCTURE', newInfra, () =>
              setNewInfra({ title: '', subtitle_or_spec: '', category_tag: 'Machinery', display_order: infraAssets.length + 1, file: null })
            )
          }
          className="row g-2 align-items-end p-3 rounded bg-light border mb-3"
        >
          <div className="col-md-3">
            <label className="form-label small fw-semibold mb-1">Bay / Machine Title</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. 5-Axis VMC Bed #2"
              value={newInfra.title}
              onChange={(e) => setNewInfra({ ...newInfra, title: e.target.value })}
              required
            />
          </div>
          <div className="col-md-4">
            <label className="form-label small fw-semibold mb-1">Technical Specs / Bed Capacity</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. Bed: 1400x800mm | ±0.02mm | .STEP CAM"
              value={newInfra.subtitle_or_spec}
              onChange={(e) => setNewInfra({ ...newInfra, subtitle_or_spec: e.target.value })}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label small fw-semibold mb-1">Bay Tag</label>
            <input
              type="text"
              className="form-control form-control-sm"
              value={newInfra.category_tag}
              onChange={(e) => setNewInfra({ ...newInfra, category_tag: e.target.value })}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label small fw-semibold mb-1">Image File</label>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.svg"
              className="form-control form-control-sm"
              onChange={(e) => setNewInfra({ ...newInfra, file: e.target.files[0] || null })}
              required
            />
          </div>
          <div className="col-md-1">
            <button type="submit" disabled={busyId === 'create-INFRASTRUCTURE'} className="btn btn-sm btn-kpc-cobalt w-100">
              {busyId === 'create-INFRASTRUCTURE' ? '...' : 'Upload'}
            </button>
          </div>
        </form>

        <div className="row g-3">{infraAssets.map((item) => renderSectionAssetCard(item, false))}</div>
      </div>

      {/* Sub-panel 4: Completed Work / Portfolio Gallery Photos */}
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
          <div>
            <span className="badge bg-kpc-amber font-mono mb-1">4. PORTFOLIO &amp; INSPECTION GALLERY</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Completed Tooling &amp; Inspection Showcase ({portfolioAssets.length})</h5>
          </div>
          <div className="d-flex flex-wrap gap-1">
            {['All', ...PORTFOLIO_CATEGORIES].map((c) => (
              <button
                key={c}
                type="button"
                className={`btn btn-sm ${portfolioCatFilter === c ? 'btn-kpc-slate' : 'btn-outline-kpc-slate'}`}
                onClick={() => setPortfolioCatFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) =>
            handleCreateMedia(e, 'PORTFOLIO_GALLERY', newPortfolio, () =>
              setNewPortfolio({
                title: '',
                subtitle_or_spec: '',
                category_tag: 'Wooden Tooling',
                display_order: portfolioAssets.length + 1,
                file: null,
              })
            )
          }
          className="row g-2 align-items-end p-3 rounded bg-light border mb-3"
        >
          <div className="col-md-3">
            <label className="form-label small fw-semibold mb-1">Project / Tooling Title</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. Slurry Pump Volute Pattern"
              value={newPortfolio.title}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, title: e.target.value })}
              required
            />
          </div>
          <div className="col-md-3">
            <label className="form-label small fw-semibold mb-1">Caption / Material &amp; Tol Spec</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. Burma Teak | 1.0% CI Shrinkage"
              value={newPortfolio.subtitle_or_spec}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, subtitle_or_spec: e.target.value })}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label small fw-semibold mb-1">Gallery Category</label>
            <select
              className="form-select form-select-sm"
              value={newPortfolio.category_tag}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, category_tag: e.target.value })}
            >
              {PORTFOLIO_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-1">
            <label className="form-label small fw-semibold mb-1">Order</label>
            <input
              type="number"
              min={1}
              className="form-control form-control-sm font-mono"
              value={newPortfolio.display_order}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, display_order: Number(e.target.value) })}
            />
          </div>
          <div className="col-md-2">
            <label className="form-label small fw-semibold mb-1">Photo File</label>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.svg"
              className="form-control form-control-sm"
              onChange={(e) => setNewPortfolio({ ...newPortfolio, file: e.target.files[0] || null })}
              required
            />
          </div>
          <div className="col-md-1">
            <button type="submit" disabled={busyId === 'create-PORTFOLIO_GALLERY'} className="btn btn-sm btn-kpc-amber w-100">
              {busyId === 'create-PORTFOLIO_GALLERY' ? '...' : 'Add'}
            </button>
          </div>
        </form>

        <div className="row g-3">{visiblePortfolio.map((item) => renderSectionAssetCard(item, true))}</div>
      </div>

      {/* Edit Media Metadata Modal */}
      {editingAsset && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form onSubmit={handleSaveEditModal} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold">Edit Media Details</h5>
                <button type="button" className="btn-close btn-close-white" onClick={() => setEditingAsset(null)}></button>
              </div>
              <div className="modal-body d-grid gap-2">
                <div>
                  <label className="form-label small fw-semibold mb-1">Title</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={editingAsset.title}
                    onChange={(e) => setEditingAsset({ ...editingAsset, title: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Caption / Engineering Specs</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={editingAsset.subtitle_or_spec || ''}
                    onChange={(e) => setEditingAsset({ ...editingAsset, subtitle_or_spec: e.target.value })}
                  />
                </div>
                <div className="row g-2">
                  <div className="col-7">
                    <label className="form-label small fw-semibold mb-1">Category Tag</label>
                    {editingAsset.allowCategoryTagSelect ? (
                      <select
                        className="form-select form-select-sm"
                        value={editingAsset.category_tag || PORTFOLIO_CATEGORIES[0]}
                        onChange={(e) => setEditingAsset({ ...editingAsset, category_tag: e.target.value })}
                      >
                        {PORTFOLIO_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={editingAsset.category_tag || ''}
                        onChange={(e) => setEditingAsset({ ...editingAsset, category_tag: e.target.value })}
                      />
                    )}
                  </div>
                  <div className="col-5">
                    <label className="form-label small fw-semibold mb-1">Display Order</label>
                    <input
                      type="number"
                      min={1}
                      className="form-control form-control-sm font-mono"
                      value={editingAsset.display_order}
                      onChange={(e) => setEditingAsset({ ...editingAsset, display_order: Number(e.target.value) })}
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditingAsset(null)}>
                  Cancel
                </button>
                <button type="submit" disabled={busyId === `edit-${editingAsset.id}`} className="btn btn-sm btn-kpc-cobalt">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
