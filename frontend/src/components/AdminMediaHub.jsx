import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile, compressImageFiles } from '../utils/imageCompressor';
import { validateMinLength, validateNumberRange } from '../utils/validators';
import KPCLogo from './KPCLogo';
import SubTabBar from './SubTabBar';

const PORTFOLIO_CATEGORIES = ['Wooden Tooling', 'Metallic CNC', 'Core Boxes', 'Quality Inspection'];
const INFRA_BAY_TAGS = [
  'Machinery',
  'Woodworking',
  'Quality Lab',
  'CNC / VMC',
  'Core Box Bay',
  'Pattern Coating',
  'Dispatch',
];

function computeNextOrder(items) {
  return items.reduce((mx, item) => Math.max(mx, Number(item.display_order) || 0), 0) + 1;
}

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
}) {
  const [busyId, setBusyId] = useState(null);
  const [mediaSubTab, setMediaSubTab] = useState('logo_hero');
  const [editingAsset, setEditingAsset] = useState(null);
  const [portfolioCatFilter, setPortfolioCatFilter] = useState('All');

  // Staged compressed multi-photo previews per product_id
  const [stagedProductPhotos, setStagedProductPhotos] = useState({});
  const [dragProdId, setDragProdId] = useState(null);

  const heroAssets = useMemo(
    () => mediaAssets.filter((m) => m.section_key === 'HERO_BANNER'),
    [mediaAssets]
  );
  const infraAssets = useMemo(
    () => mediaAssets.filter((m) => m.section_key === 'INFRASTRUCTURE'),
    [mediaAssets]
  );
  const portfolioAssets = useMemo(
    () => mediaAssets.filter((m) => m.section_key === 'PORTFOLIO_GALLERY'),
    [mediaAssets]
  );

  const nextHeroOrder = useMemo(() => computeNextOrder(heroAssets), [heroAssets]);
  const nextInfraOrder = useMemo(() => computeNextOrder(infraAssets), [infraAssets]);
  const nextPortfolioOrder = useMemo(() => computeNextOrder(portfolioAssets), [portfolioAssets]);

  const [newHero, setNewHero] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: 'Plant Banner',
    display_order: nextHeroOrder,
    file: null,
    previewUrl: '',
    sizeKb: 0,
  });
  const [newInfra, setNewInfra] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: INFRA_BAY_TAGS[0],
    display_order: nextInfraOrder,
    file: null,
    previewUrl: '',
    sizeKb: 0,
  });
  const [newPortfolio, setNewPortfolio] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: PORTFOLIO_CATEGORIES[0],
    display_order: nextPortfolioOrder,
    file: null,
    previewUrl: '',
    sizeKb: 0,
  });

  useEffect(() => {
    setNewHero((prev) => ({ ...prev, display_order: nextHeroOrder }));
  }, [nextHeroOrder]);

  useEffect(() => {
    setNewInfra((prev) => ({ ...prev, display_order: nextInfraOrder }));
  }, [nextInfraOrder]);

  useEffect(() => {
    setNewPortfolio((prev) => ({ ...prev, display_order: nextPortfolioOrder }));
  }, [nextPortfolioOrder]);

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

  const prepareSingleFilePreview = async (rawFile, setter) => {
    if (!rawFile) {
      setter((prev) => {
        if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { ...prev, file: null, previewUrl: '', sizeKb: 0 };
      });
      return;
    }
    try {
      const compressed = await compressImageFile(rawFile);
      const previewUrl = URL.createObjectURL(compressed);
      const sizeKb = Math.max(1, Math.round(compressed.size / 1024));
      setter((prev) => {
        if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { ...prev, file: compressed, previewUrl, sizeKb };
      });
    } catch (err) {
      onFeedback(`Image Preview Error: ${err.message}`);
    }
  };

  const handleStageProductFiles = async (prodId, fileList) => {
    if (!fileList || fileList.length === 0) return;
    try {
      const compressed = await compressImageFiles(fileList);
      const items = compressed.map((f) => ({
        file: f,
        previewUrl: URL.createObjectURL(f),
        sizeKb: Math.max(1, Math.round(f.size / 1024)),
      }));
      setStagedProductPhotos((prev) => ({
        ...prev,
        [prodId]: [...(prev[prodId] || []), ...items],
      }));
    } catch (err) {
      onFeedback(`Photo Selection Error: ${err.message}`);
    }
  };

  const handleClearStagedProductPhotos = (prodId) => {
    const existing = stagedProductPhotos[prodId] || [];
    existing.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setStagedProductPhotos((prev) => {
      const next = { ...prev };
      delete next[prodId];
      return next;
    });
  };

  const handleConfirmStagedProductUpload = async (prod) => {
    const staged = stagedProductPhotos[prod.id] || [];
    if (staged.length === 0) return;
    setBusyId(`prod-upload-${prod.id}`);
    try {
      await onUploadProductPhotos(
        prod.id,
        staged.map((s) => s.file),
        (prod.images || []).length === 0
      );
      handleClearStagedProductPhotos(prod.id);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateMedia = async (e, sectionKey, formState, resetFn) => {
    e.preventDefault();
    const titleErr = validateMinLength(formState.title, 2, 'Media Title');
    const orderErr = validateNumberRange(formState.display_order ?? 1, 'Display Order', { min: 1, max: 999 });
    if (titleErr || orderErr) {
      onFeedback(`Validation Error: ${titleErr || orderErr}`);
      return;
    }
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
      if (formState.previewUrl) URL.revokeObjectURL(formState.previewUrl);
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

  const handleMoveOrder = async (sectionKey, sectionList, currentIdx, direction) => {
    const swapIdx = currentIdx + direction;
    if (swapIdx < 0 || swapIdx >= sectionList.length) return;
    const reordered = [...sectionList];
    const [moved] = reordered.splice(currentIdx, 1);
    reordered.splice(swapIdx, 0, moved);
    setBusyId(`reorder-${moved.id}`);
    try {
      await apiFetch('/api/media/reorder', {
        method: 'POST',
        body: JSON.stringify({
          section_key: sectionKey,
          ordered_ids: reordered.map((x) => x.id),
        }),
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { section_key: sectionKey });
      onFeedback(`Updated ${sectionKey.replace(/_/g, ' ').toLowerCase()} display order.`);
      await onRefresh();
    } catch (err) {
      onFeedback(`Reorder Error: ${err.message}`);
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
    const err =
      validateMinLength(editingAsset.title, 2, 'Media Title') ||
      validateNumberRange(editingAsset.display_order ?? 1, 'Display Order', { min: 1, max: 999 });
    if (err) {
      onFeedback(`Validation Error: ${err}`);
      return;
    }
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

  const renderSectionAssetCard = (item, sectionList, idx, sectionKey, allowCategoryTagSelect = false) => (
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
        <div className="d-flex flex-wrap align-items-center gap-1 pt-2 border-top">
          <div className="btn-group btn-group-sm" role="group" aria-label="Reorder slide">
            <button
              type="button"
              className="btn btn-outline-secondary py-0 px-1"
              title="Move earlier"
              disabled={idx === 0 || busyId === `reorder-${item.id}`}
              onClick={() => handleMoveOrder(sectionKey, sectionList, idx, -1)}
            >
              &larr;
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary py-0 px-1"
              title="Move later"
              disabled={idx >= sectionList.length - 1 || busyId === `reorder-${item.id}`}
              onClick={() => handleMoveOrder(sectionKey, sectionList, idx, 1)}
            >
              &rarr;
            </button>
          </div>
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
            title="Delete media"
          >
            <i className="bi bi-trash"></i>
          </button>
        </div>
      </div>
    </div>
  );

  const totalProductPhotos = products.reduce((sum, p) => sum + (p.images || []).length, 0);

  return (
    <div className="d-grid gap-3">
      <SubTabBar
        tabs={[
          { key: 'logo_hero', label: 'Logo & Hero Carousel', icon: 'bi-image', badge: heroAssets.length },
          { key: 'products', label: 'Product Catalogue Photos', icon: 'bi-box-seam', badge: totalProductPhotos },
          { key: 'infrastructure', label: 'Shop-Floor Machinery Bays', icon: 'bi-building-gear', badge: infraAssets.length },
          { key: 'portfolio', label: 'Completed Work Gallery', icon: 'bi-images', badge: portfolioAssets.length },
        ]}
        activeKey={mediaSubTab}
        onChange={setMediaSubTab}
      />

      {/* Sub-panel 1: Company Logo, Multi-Slide Hero Carousel & Public Pricing Display */}
      {mediaSubTab === 'logo_hero' && (
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 border-bottom pb-3 mb-3">
          <div>
            <span className="badge bg-kpc-cobalt font-mono mb-1">1. BRANDING &amp; HERO CAROUSEL</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Company Logo, Hero Plant Slides &amp; B2B Price Display</h5>
            <small className="text-muted">
              Centralized control for branding and multi-slide Hero showcase on the public homepage.
            </small>
          </div>
          <div className="text-md-end">
            <div className="small fw-bold text-kpc-slate mb-1">Public Catalogue Price Display:</div>
            <div className="btn-group btn-group-sm mb-1" role="group" aria-label="Public catalogue price display mode">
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
            <div className="text-muted" style={{ fontSize: '0.73rem' }}>
              Controls whether visitors see &ldquo;Price on Drawing &amp; Size&rdquo; or indicative base prices on public cards.
            </div>
          </div>
        </div>

        <div className="row g-3 mb-3">
          <div className="col-md-4">
            <div className="border rounded p-3 bg-light h-100 d-flex flex-column justify-content-between">
              <div className="d-flex align-items-center gap-3 mb-3">
                <KPCLogo size={54} customLogoUrl={companyInfo?.logo_url} />
                <div>
                  <div className="fw-bold text-kpc-slate">Company Brand Emblem</div>
                  <div className="small text-muted">Shown in Navbar &amp; Auth header</div>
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

          <div className="col-md-8">
            <form
              noValidate
              onSubmit={(e) =>
                handleCreateMedia(e, 'HERO_BANNER', newHero, () =>
                  setNewHero({
                    title: '',
                    subtitle_or_spec: '',
                    category_tag: 'Plant Banner',
                    display_order: nextHeroOrder,
                    file: null,
                    previewUrl: '',
                    sizeKb: 0,
                  })
                )
              }
              className="border rounded p-3 bg-light h-100"
            >
              <div className="d-flex justify-content-between align-items-center mb-2">
                <div className="fw-bold text-kpc-slate small">
                  <i className="bi bi-plus-circle text-kpc-cobalt me-1"></i>+ Add Hero Slide (Carousel Active when 2+ Slides)
                </div>
                <span className="badge bg-white text-kpc-slate border font-mono">
                  {heroAssets.length} {heroAssets.length === 1 ? 'Slide' : 'Slides'}
                </span>
              </div>
              <div className="row g-2 align-items-end">
                <div className="col-md-4">
                  <label className="form-label small fw-semibold mb-1">Slide Headline *</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. 5-Axis CNC Pattern Shop"
                    value={newHero.title}
                    onChange={(e) => setNewHero({ ...newHero, title: e.target.value })}
                    required
                  />
                </div>
                <div className="col-md-4">
                  <label className="form-label small fw-semibold mb-1">Caption / Spec Tag</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. ISO 2768-f · ±0.05 mm"
                    value={newHero.subtitle_or_spec}
                    onChange={(e) => setNewHero({ ...newHero, subtitle_or_spec: e.target.value })}
                  />
                </div>
                <div className="col-md-1">
                  <label className="form-label small fw-semibold mb-1">Order</label>
                  <input
                    type="number"
                    min={1}
                    className="form-control form-control-sm font-mono"
                    value={newHero.display_order}
                    onChange={(e) => setNewHero({ ...newHero, display_order: Number(e.target.value) })}
                  />
                </div>
                <div className="col-md-3">
                  <label className="form-label small fw-semibold mb-1">Slide Image</label>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg"
                    className="form-control form-control-sm"
                    onChange={(e) => prepareSingleFilePreview(e.target.files[0], setNewHero)}
                    required
                  />
                </div>
              </div>
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">
                {newHero.previewUrl ? (
                  <div className="d-flex align-items-center gap-2 bg-white border rounded px-2 py-1 small">
                    <img src={newHero.previewUrl} alt="Hero slide preview" className="rounded" style={{ width: '48px', height: '32px', objectFit: 'cover' }} />
                    <span className="font-mono text-success fw-semibold">{newHero.sizeKb} KB ready</span>
                  </div>
                ) : (
                  <small className="text-muted">Auto-compressed under 2 MB before upload.</small>
                )}
                <button type="submit" disabled={busyId === 'create-HERO_BANNER'} className="btn btn-sm btn-kpc-cobalt">
                  {busyId === 'create-HERO_BANNER' ? 'Uploading...' : '+ Add Hero Slide'}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="row g-3">
          {heroAssets.map((item, idx) => renderSectionAssetCard(item, heroAssets, idx, 'HERO_BANNER', false))}
        </div>
      </div>
      )}

      {/* Sub-panel 2: Product Catalogue Photos */}
      {mediaSubTab === 'products' && (
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
          <div>
            <span className="badge bg-kpc-slate font-mono mb-1">2. PRODUCT CATALOGUE PHOTOS</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Standard &amp; Custom Pattern Product Images ({products.length})</h5>
          </div>
          <small className="text-muted">
            Select or drop multiple photos at once, preview compressed KB sizes, set primary thumbnail, or delete.
          </small>
        </div>

        <div className="row g-3">
          {products.map((p) => {
            const imgCount = (p.images || []).length;
            const staged = stagedProductPhotos[p.id] || [];
            return (
              <div key={p.id} className="col-md-6 col-xl-4">
                <div
                  className={`border rounded p-3 bg-white h-100 d-flex flex-column ${
                    dragProdId === p.id ? 'border-primary border-2 bg-light' : ''
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragProdId(p.id);
                  }}
                  onDragLeave={() => setDragProdId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragProdId(null);
                    handleStageProductFiles(p.id, e.dataTransfer.files);
                  }}
                >
                  <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div>
                      <span className="badge bg-kpc-slate font-mono">{p.sku}</span>
                      <div className="fw-bold text-kpc-slate small mt-1">{p.name}</div>
                    </div>
                    <span className="badge bg-light text-kpc-slate border font-mono">
                      {imgCount} {imgCount === 1 ? 'Photo' : 'Photos'}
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
                              Set Primary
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

                  {staged.length > 0 && (
                    <div className="border rounded p-2 bg-light mb-2">
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <span className="small fw-semibold text-kpc-slate">
                          Staged ({staged.length}) ·{' '}
                          <span className="font-mono text-success">
                            {staged.reduce((sum, s) => sum + s.sizeKb, 0)} KB
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                          onClick={() => handleClearStagedProductPhotos(p.id)}
                        >
                          Clear
                        </button>
                      </div>
                      <div className="d-flex gap-1 overflow-auto mb-2">
                        {staged.map((st, idx) => (
                          <div key={idx} className="position-relative flex-shrink-0 border rounded bg-white p-1" style={{ width: '64px' }}>
                            <img src={st.previewUrl} alt="Staged preview" className="w-100 rounded" style={{ height: '42px', objectFit: 'cover' }} />
                            <div className="font-mono text-center text-muted" style={{ fontSize: '0.62rem' }}>
                              {st.sizeKb} KB
                            </div>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={busyId === `prod-upload-${p.id}`}
                        className="btn btn-sm btn-kpc-amber w-100 fw-semibold"
                        onClick={() => handleConfirmStagedProductUpload(p)}
                      >
                        {busyId === `prod-upload-${p.id}`
                          ? 'Uploading...'
                          : `Upload ${staged.length} ${staged.length === 1 ? 'Photo' : 'Photos'}`}
                      </button>
                    </div>
                  )}

                  <div className="mt-auto pt-2 border-top">
                    <label className="btn btn-sm btn-kpc-cobalt w-100 mb-0">
                      <i className="bi bi-plus-circle me-1"></i>+ Add Photo (Multi-Select / Drop)
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.svg"
                        multiple
                        hidden
                        onChange={(e) => {
                          handleStageProductFiles(p.id, e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Sub-panel 3: Machinery & Infrastructure Section Photos */}
      {mediaSubTab === 'infrastructure' && (
      <div className="kpc-card p-3 p-md-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-3">
          <div>
            <span className="badge bg-kpc-cobalt font-mono mb-1">3. MACHINERY &amp; INFRASTRUCTURE</span>
            <h5 className="fw-bold text-kpc-slate mb-0">Shop-Floor Bays &amp; CMM Metrology Photos ({infraAssets.length})</h5>
          </div>
        </div>

        <form
          noValidate
          onSubmit={(e) =>
            handleCreateMedia(e, 'INFRASTRUCTURE', newInfra, () =>
              setNewInfra({
                title: '',
                subtitle_or_spec: '',
                category_tag: INFRA_BAY_TAGS[0],
                display_order: nextInfraOrder,
                file: null,
                previewUrl: '',
                sizeKb: 0,
              })
            )
          }
          className="p-3 rounded bg-light border mb-3"
        >
          <div className="row g-2 align-items-end">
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
            <div className="col-md-3">
              <label className="form-label small fw-semibold mb-1">Technical Specs / Bed Capacity</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="e.g. Bed: 1400x800mm | ±0.02mm"
                value={newInfra.subtitle_or_spec}
                onChange={(e) => setNewInfra({ ...newInfra, subtitle_or_spec: e.target.value })}
              />
            </div>
            <div className="col-md-2">
              <label className="form-label small fw-semibold mb-1">Bay Tag</label>
              <select
                className="form-select form-select-sm"
                value={newInfra.category_tag}
                onChange={(e) => setNewInfra({ ...newInfra, category_tag: e.target.value })}
              >
                {INFRA_BAY_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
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
                value={newInfra.display_order}
                onChange={(e) => setNewInfra({ ...newInfra, display_order: Number(e.target.value) })}
              />
            </div>
            <div className="col-md-2">
              <label className="form-label small fw-semibold mb-1">Image File</label>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.svg"
                className="form-control form-control-sm"
                onChange={(e) => prepareSingleFilePreview(e.target.files[0], setNewInfra)}
                required
              />
            </div>
            <div className="col-md-1">
              <button type="submit" disabled={busyId === 'create-INFRASTRUCTURE'} className="btn btn-sm btn-kpc-cobalt w-100">
                {busyId === 'create-INFRASTRUCTURE' ? '...' : 'Upload'}
              </button>
            </div>
          </div>
          {newInfra.previewUrl && (
            <div className="d-inline-flex align-items-center gap-2 bg-white border rounded px-2 py-1 mt-2 small">
              <img src={newInfra.previewUrl} alt="Infra preview" className="rounded" style={{ width: '48px', height: '32px', objectFit: 'cover' }} />
              <span className="font-mono text-success fw-semibold">Compressed: {newInfra.sizeKb} KB</span>
            </div>
          )}
        </form>

        <div className="row g-3">
          {infraAssets.map((item, idx) =>
            renderSectionAssetCard(item, infraAssets, idx, 'INFRASTRUCTURE', false)
          )}
        </div>
      </div>
      )}

      {/* Sub-panel 4: Completed Work / Portfolio Gallery Photos */}
      {mediaSubTab === 'portfolio' && (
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
          noValidate
          onSubmit={(e) =>
            handleCreateMedia(e, 'PORTFOLIO_GALLERY', newPortfolio, () =>
              setNewPortfolio({
                title: '',
                subtitle_or_spec: '',
                category_tag: PORTFOLIO_CATEGORIES[0],
                display_order: nextPortfolioOrder,
                file: null,
                previewUrl: '',
                sizeKb: 0,
              })
            )
          }
          className="p-3 rounded bg-light border mb-3"
        >
          <div className="row g-2 align-items-end">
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
                onChange={(e) => prepareSingleFilePreview(e.target.files[0], setNewPortfolio)}
                required
              />
            </div>
            <div className="col-md-1">
              <button type="submit" disabled={busyId === 'create-PORTFOLIO_GALLERY'} className="btn btn-sm btn-kpc-amber w-100">
                {busyId === 'create-PORTFOLIO_GALLERY' ? '...' : 'Add'}
              </button>
            </div>
          </div>
          {newPortfolio.previewUrl && (
            <div className="d-inline-flex align-items-center gap-2 bg-white border rounded px-2 py-1 mt-2 small">
              <img src={newPortfolio.previewUrl} alt="Portfolio preview" className="rounded" style={{ width: '48px', height: '32px', objectFit: 'cover' }} />
              <span className="font-mono text-success fw-semibold">Compressed: {newPortfolio.sizeKb} KB</span>
            </div>
          )}
        </form>

        <div className="row g-3">
          {visiblePortfolio.map((item) => {
            const fullIdx = portfolioAssets.findIndex((a) => a.id === item.id);
            return renderSectionAssetCard(item, portfolioAssets, fullIdx, 'PORTFOLIO_GALLERY', true);
          })}
        </div>
      </div>
      )}

      {/* Edit Media Metadata Modal */}
      {editingAsset && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form noValidate onSubmit={handleSaveEditModal} className="modal-content">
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
                    <label className="form-label small fw-semibold mb-1">Category / Bay Tag</label>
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
                    ) : editingAsset.section_key === 'INFRASTRUCTURE' ? (
                      <select
                        className="form-select form-select-sm"
                        value={editingAsset.category_tag || INFRA_BAY_TAGS[0]}
                        onChange={(e) => setEditingAsset({ ...editingAsset, category_tag: e.target.value })}
                      >
                        {INFRA_BAY_TAGS.map((tag) => (
                          <option key={tag} value={tag}>
                            {tag}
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
