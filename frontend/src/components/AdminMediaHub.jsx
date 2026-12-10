import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { compressImageFile, compressImageFiles } from '../utils/imageCompressor';
import { validateMinLength } from '../utils/validators';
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

const ADD_MODAL_META = {
  HERO_BANNER: {
    heading: 'Add Hero Banner',
    titleLabel: 'Banner Headline *',
    titlePlaceholder: 'e.g. 5-Axis CNC Pattern Shop',
    specLabel: 'Subtitle / Tagline',
    specPlaceholder: 'e.g. Custom Wooden & Metallic Foundry Tooling',
    submitLabel: 'Save Hero Banner',
  },
  INFRASTRUCTURE: {
    heading: 'Add Machinery Photo',
    titleLabel: 'Machine / Bay Name *',
    titlePlaceholder: 'e.g. 5-Axis VMC Machining Center',
    specLabel: 'Technical Specs / Bed Capacity',
    specPlaceholder: 'e.g. 1400 x 800 mm Bed Capacity',
    categoryLabel: 'Workshop Area',
    submitLabel: 'Save Machinery Photo',
  },
  PORTFOLIO_GALLERY: {
    heading: 'Add Gallery Photo',
    titleLabel: 'Project / Pattern Title *',
    titlePlaceholder: 'e.g. Slurry Pump Volute Pattern',
    specLabel: 'Material & Tooling Caption',
    specPlaceholder: 'e.g. Seasoned Burma Teak Pattern & Core Box',
    categoryLabel: 'Gallery Category',
    submitLabel: 'Save Gallery Photo',
  },
};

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
  onEditProduct,
  onOpenAddCategory,
  onOpenAddProduct,
}) {
  const [busyId, setBusyId] = useState(null);
  const [mediaSubTab, setMediaSubTab] = useState('logo_hero');
  const [portfolioCatFilter, setPortfolioCatFilter] = useState('All');
  const [customGalleryCats, setCustomGalleryCats] = useState([]);
  const [galleryFilterCatInputOpen, setGalleryFilterCatInputOpen] = useState(false);
  const [newGalleryFilterCat, setNewGalleryFilterCat] = useState('');
  const [modalCatInputOpen, setModalCatInputOpen] = useState(false);
  const [modalNewCatName, setModalNewCatName] = useState('');

  // Unified Add Modal state (HERO_BANNER | INFRASTRUCTURE | PORTFOLIO_GALLERY | null)
  const [addModalSection, setAddModalSection] = useState(null);
  const [addForm, setAddForm] = useState({
    title: '',
    subtitle_or_spec: '',
    category_tag: '',
    file: null,
    previewUrl: '',
  });

  // Unified Edit Media Modal state (image + metadata in one modal)
  const [editingAsset, setEditingAsset] = useState(null);

  // Product Photo Edit / Replace Modal state
  const [editingProdPhoto, setEditingProdPhoto] = useState(null);
  const [modalError, setModalError] = useState('');

  // Staged multi-photo previews per product_id
  const [stagedProductPhotos, setStagedProductPhotos] = useState({});
  const [dragProdId, setDragProdId] = useState(null);
  const stagedRef = useRef(stagedProductPhotos);
  stagedRef.current = stagedProductPhotos;

  useEffect(() => {
    return () => {
      Object.values(stagedRef.current || {}).forEach((arr) => {
        (arr || []).forEach((item) => {
          if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
        });
      });
    };
  }, []);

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

  const galleryCategories = useMemo(() => {
    const merged = [...PORTFOLIO_CATEGORIES];
    const pushUnique = (val) => {
      const clean = String(val || '').trim();
      if (!clean) return;
      if (!merged.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        merged.push(clean);
      }
    };
    customGalleryCats.forEach(pushUnique);
    portfolioAssets.forEach((m) => pushUnique(m.category_tag));
    return merged;
  }, [customGalleryCats, portfolioAssets]);

  const addCustomGalleryCategory = (rawName, onSelected) => {
    const clean = String(rawName || '').trim();
    if (clean.length < 2) {
      onFeedback?.('Category Error: Enter at least 2 characters for the gallery category.');
      return false;
    }
    setCustomGalleryCats((prev) =>
      prev.some((c) => c.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    onSelected?.(clean);
    return true;
  };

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
          description: 'Public catalogue pricing mode',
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

  const openAddModal = (sectionKey) => {
    if (addForm.previewUrl) URL.revokeObjectURL(addForm.previewUrl);
    const defaultTag =
      sectionKey === 'INFRASTRUCTURE'
        ? INFRA_BAY_TAGS[0]
        : sectionKey === 'PORTFOLIO_GALLERY'
        ? PORTFOLIO_CATEGORIES[0]
        : 'Plant Banner';
    setModalError('');
    setModalCatInputOpen(false);
    setModalNewCatName('');
    setAddForm({
      title: '',
      subtitle_or_spec: '',
      category_tag: defaultTag,
      file: null,
      previewUrl: '',
    });
    setAddModalSection(sectionKey);
  };

  const closeAddModal = () => {
    if (addForm.previewUrl) URL.revokeObjectURL(addForm.previewUrl);
    setModalError('');
    setModalCatInputOpen(false);
    setModalNewCatName('');
    setAddForm({
      title: '',
      subtitle_or_spec: '',
      category_tag: '',
      file: null,
      previewUrl: '',
    });
    setAddModalSection(null);
  };

  const handleAddModalFileChange = async (rawFile) => {
    setModalError('');
    if (!rawFile) {
      if (addForm.previewUrl) URL.revokeObjectURL(addForm.previewUrl);
      setAddForm((prev) => ({ ...prev, file: null, previewUrl: '' }));
      return;
    }
    try {
      const prepared = await compressImageFile(rawFile);
      const previewUrl = URL.createObjectURL(prepared);
      if (addForm.previewUrl) URL.revokeObjectURL(addForm.previewUrl);
      setAddForm((prev) => ({ ...prev, file: prepared, previewUrl }));
    } catch (err) {
      setModalError(err.message || 'Unable to preview selected image.');
    }
  };

  const handleCreateMedia = async (e) => {
    e.preventDefault();
    if (!addModalSection) return;
    setModalError('');
    const titleErr = validateMinLength(addForm.title, 2, 'Title');
    if (titleErr) {
      setModalError(titleErr);
      return;
    }
    if (!addForm.file) {
      setModalError('Please select a photo (.jpg, .png, .webp, .svg) before saving.');
      return;
    }
    const sectionList =
      addModalSection === 'HERO_BANNER'
        ? heroAssets
        : addModalSection === 'INFRASTRUCTURE'
        ? infraAssets
        : portfolioAssets;
    const nextOrder = computeNextOrder(sectionList);

    setBusyId(`create-${addModalSection}`);
    try {
      const preparedFile = await compressImageFile(addForm.file);
      const fd = new FormData();
      fd.append('section_key', addModalSection);
      fd.append('title', addForm.title.trim());
      fd.append('subtitle_or_spec', (addForm.subtitle_or_spec || '').trim());
      fd.append('category_tag', addForm.category_tag || '');
      fd.append('display_order', String(nextOrder));
      fd.append('is_active', 'true');
      fd.append('file', preparedFile);
      await apiFetch('/api/media', { method: 'POST', body: fd });
      realtimeBus.publishLocal('MEDIA_UPDATED', { section_key: addModalSection });
      if (
        addModalSection === 'PORTFOLIO_GALLERY' &&
        portfolioCatFilter !== 'All' &&
        portfolioCatFilter.toLowerCase() !== (addForm.category_tag || '').toLowerCase()
      ) {
        setPortfolioCatFilter(addForm.category_tag || 'All');
      }
      closeAddModal();
      onFeedback('New photo added to live website.');
      await onRefresh();
    } catch (err) {
      setModalError(err.message || 'Unable to upload photo.');
    } finally {
      setBusyId(null);
    }
  };

  const openUnifiedEditModal = (item) => {
    setModalError('');
    setModalCatInputOpen(false);
    setModalNewCatName('');
    setEditingAsset({
      ...item,
      newFile: null,
      newPreviewUrl: '',
    });
  };

  const closeUnifiedEditModal = () => {
    if (editingAsset?.newPreviewUrl) URL.revokeObjectURL(editingAsset.newPreviewUrl);
    setModalError('');
    setModalCatInputOpen(false);
    setModalNewCatName('');
    setEditingAsset(null);
  };

  const handleEditModalFileChange = async (rawFile) => {
    if (!rawFile || !editingAsset) return;
    setModalError('');
    try {
      const prepared = await compressImageFile(rawFile);
      const newPreviewUrl = URL.createObjectURL(prepared);
      if (editingAsset.newPreviewUrl) URL.revokeObjectURL(editingAsset.newPreviewUrl);
      setEditingAsset((prev) => ({ ...prev, newFile: prepared, newPreviewUrl }));
    } catch (err) {
      setModalError(err.message || 'Unable to preview replacement photo.');
    }
  };

  const handleSaveEditModal = async (e) => {
    e.preventDefault();
    if (!editingAsset) return;
    setModalError('');
    const err = validateMinLength(editingAsset.title, 2, 'Title');
    if (err) {
      setModalError(err);
      return;
    }
    setBusyId(`edit-${editingAsset.id}`);
    try {
      const fd = new FormData();
      fd.append('title', editingAsset.title.trim());
      fd.append('subtitle_or_spec', (editingAsset.subtitle_or_spec || '').trim());
      fd.append('category_tag', editingAsset.category_tag || '');
      fd.append('display_order', String(Number(editingAsset.display_order || 1)));
      fd.append('is_active', editingAsset.is_active ? 'true' : 'false');
      if (editingAsset.newFile) {
        const preparedFile = await compressImageFile(editingAsset.newFile);
        fd.append('file', preparedFile);
      }
      await apiFetch(`/api/media/${editingAsset.id}`, {
        method: 'PUT',
        body: fd,
      });
      realtimeBus.publishLocal('MEDIA_UPDATED', { media_id: editingAsset.id });
      if (
        editingAsset.section_key === 'PORTFOLIO_GALLERY' &&
        portfolioCatFilter !== 'All' &&
        portfolioCatFilter.toLowerCase() !== (editingAsset.category_tag || '').toLowerCase()
      ) {
        setPortfolioCatFilter(editingAsset.category_tag || 'All');
      }
      closeUnifiedEditModal();
      onFeedback('Media details updated live.');
      await onRefresh();
    } catch (err) {
      setModalError(err.message || 'Unable to save media changes.');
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
      realtimeBus.publishLocal('MEDIA_UPDATED', { media_id: asset.id });
      onFeedback(`${asset.title} is now ${!asset.is_active ? 'visible' : 'hidden'} on website.`);
      await onRefresh();
    } catch (err) {
      onFeedback(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAsset = async (asset) => {
    if (!window.confirm(`Delete "${asset.title}"?`)) return;
    setBusyId(`del-${asset.id}`);
    try {
      await apiFetch(`/api/media/${asset.id}`, { method: 'DELETE' });
      realtimeBus.publishLocal('MEDIA_UPDATED', { deleted_media_id: asset.id });
      onFeedback(`Deleted "${asset.title}".`);
      await onRefresh();
    } catch (err) {
      onFeedback(err.message);
    } finally {
      setBusyId(null);
    }
  };

  // Product photo staging & replacement handlers
  const handleStageProductFiles = async (prodId, fileList) => {
    if (!fileList || fileList.length === 0) return;
    try {
      const preparedFiles = await compressImageFiles(fileList);
      const items = preparedFiles.map((f) => ({
        file: f,
        previewUrl: URL.createObjectURL(f),
      }));
      setStagedProductPhotos((prev) => ({
        ...prev,
        [prodId]: [...(prev[prodId] || []), ...items],
      }));
    } catch (err) {
      onFeedback(`Photo Selection Error: ${err.message}`);
    }
  };

  const handleRemoveStagedProductPhoto = (prodId, idx) => {
    setStagedProductPhotos((prev) => {
      const list = prev[prodId] || [];
      const target = list[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      const remaining = list.filter((_, i) => i !== idx);
      if (remaining.length === 0) {
        const next = { ...prev };
        delete next[prodId];
        return next;
      }
      return { ...prev, [prodId]: remaining };
    });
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

  const openEditProductPhotoModal = (product, image) => {
    setModalError('');
    setEditingProdPhoto({
      product,
      image,
      alt_text: image.alt_text || product.name,
      is_primary: Boolean(image.is_primary),
      file: null,
      previewUrl: '',
    });
  };

  const closeEditProductPhotoModal = () => {
    if (editingProdPhoto?.previewUrl) URL.revokeObjectURL(editingProdPhoto.previewUrl);
    setModalError('');
    setEditingProdPhoto(null);
  };

  const handleProductPhotoReplacePick = async (rawFile) => {
    if (!rawFile || !editingProdPhoto) return;
    setModalError('');
    try {
      const prepared = await compressImageFile(rawFile);
      const previewUrl = URL.createObjectURL(prepared);
      if (editingProdPhoto.previewUrl) URL.revokeObjectURL(editingProdPhoto.previewUrl);
      setEditingProdPhoto((prev) => ({ ...prev, file: prepared, previewUrl }));
    } catch (err) {
      setModalError(err.message || 'Unable to preview replacement photo.');
    }
  };

  const handleSaveProductPhotoEdit = async (e) => {
    e.preventDefault();
    if (!editingProdPhoto) return;
    setModalError('');
    const { product, image, alt_text, is_primary, file } = editingProdPhoto;
    setBusyId(`prod-img-${image.id}`);
    try {
      const fd = new FormData();
      fd.append('alt_text', (alt_text || product.name).trim());
      fd.append('is_primary', is_primary ? 'true' : 'false');
      if (file) {
        const preparedFile = await compressImageFile(file);
        fd.append('file', preparedFile);
      }
      await apiFetch(`/api/catalogue/products/${product.id}/images/${image.id}`, {
        method: 'PUT',
        body: fd,
      });
      realtimeBus.publishLocal('CATALOGUE_UPDATED', { product_id: product.id, image_id: image.id });
      closeEditProductPhotoModal();
      onFeedback(`Updated photo for ${product.name}.`);
      await onRefresh();
    } catch (err) {
      setModalError(err.message || 'Unable to update product photo.');
    } finally {
      setBusyId(null);
    }
  };

  const renderSectionAssetCard = (item, showCategoryBadge = false) => (
    <div key={item.id} className="col-md-6 col-xl-4">
      <div className={`kpc-media-card ${item.is_active ? '' : 'bg-light opacity-75'}`}>
        <div className="kpc-media-thumb mb-2">
          <img src={item.image_url} alt={item.title} className="w-100 h-100" style={{ objectFit: 'cover' }} />
          {showCategoryBadge && item.category_tag && (
            <span className="position-absolute top-0 start-0 m-2 badge bg-kpc-slate">
              {item.category_tag}
            </span>
          )}
          <span className={`position-absolute top-0 end-0 m-2 badge ${item.is_active ? 'bg-success' : 'bg-secondary'}`}>
            {item.is_active ? 'Visible' : 'Hidden'}
          </span>
        </div>

        <div className="fw-bold text-kpc-slate mb-0 text-truncate" title={item.title}>{item.title}</div>
        <div className="text-muted small mb-2 text-truncate flex-grow-1" title={item.subtitle_or_spec || ''}>
          {item.subtitle_or_spec || 'No caption added yet'}
        </div>

        <div className="kpc-media-card-footer">
          <button
            type="button"
            className="btn btn-sm btn-outline-kpc-cobalt kpc-media-action-btn"
            onClick={() => openUnifiedEditModal(item)}
          >
            <i className="bi bi-pencil"></i>
            <span>Edit</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary kpc-media-action-btn"
            disabled={busyId === `toggle-${item.id}`}
            onClick={() => handleToggleActive(item)}
          >
            <i className={`bi ${item.is_active ? 'bi-eye-slash' : 'bi-eye'}`}></i>
            <span>{item.is_active ? 'Hide' : 'Show'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger kpc-media-action-btn ms-auto"
            disabled={busyId === `del-${item.id}`}
            onClick={() => handleDeleteAsset(item)}
            title="Delete photo"
          >
            <i className="bi bi-trash"></i>
            <span>Delete</span>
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
          { key: 'logo_hero', label: 'Brand Logo & Hero Banners', icon: 'bi-image', badge: heroAssets.length },
          { key: 'products', label: 'Product Photos', icon: 'bi-box-seam', badge: totalProductPhotos },
          { key: 'infrastructure', label: 'Shop-Floor & Machinery Photos', icon: 'bi-building-gear', badge: infraAssets.length },
          { key: 'portfolio', label: 'Completed Work Gallery', icon: 'bi-images', badge: portfolioAssets.length },
        ]}
        activeKey={mediaSubTab}
        onChange={setMediaSubTab}
      />

      {/* Tab 1: Brand Logo & Hero Banners */}
      {mediaSubTab === 'logo_hero' && (
        <div className="d-grid gap-2">
          <div className="kpc-card p-2 px-3">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div className="d-flex align-items-center gap-3">
                <div className="p-1 bg-white rounded-3 border shadow-sm">
                  <KPCLogo size={42} customLogoUrl={companyInfo?.logo_url} />
                </div>
                <div>
                  <h6 className="fw-bold text-kpc-slate mb-0">Company Logo &amp; Brand Emblem</h6>
                  <small className="text-muted d-block mb-1" style={{ fontSize: '0.75rem' }}>
                    Displayed in the top navigation bar and printed GST documents.
                  </small>
                  <div className="d-flex flex-wrap gap-2">
                    <label
                      className={`btn btn-sm btn-kpc-cobalt kpc-media-action-btn mb-0 ${
                        busyId === 'company-logo' ? 'disabled opacity-75' : ''
                      }`}
                    >
                      <i className="bi bi-pencil"></i>
                      <span>{busyId === 'company-logo' ? 'Updating...' : 'Change Logo'}</span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.svg"
                        hidden
                        disabled={busyId === 'company-logo'}
                        onChange={async (e) => {
                          const picked = e.target.files?.[0];
                          e.target.value = '';
                          if (!picked) return;
                          setBusyId('company-logo');
                          try {
                            await onUploadCompanyMedia('logo', picked);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      />
                    </label>
                    {companyInfo?.logo_url && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger kpc-media-action-btn"
                        disabled={busyId === 'company-logo'}
                        onClick={async () => {
                          setBusyId('company-logo');
                          try {
                            await onDeleteCompanyMedia('logo');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        <i className="bi bi-arrow-counterclockwise"></i>
                        <span>Reset Default</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="text-md-end">
                <div className="small fw-bold text-kpc-slate mb-1">Public Catalogue Price Display</div>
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
            </div>
          </div>

          <div className="kpc-card p-3">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-2 mb-2">
              <div>
                <h5 className="fw-bold text-kpc-slate mb-0">Hero Banner Slides ({heroAssets.length})</h5>
                <small className="text-muted">
                  Homepage banner images, headlines, and subtitles shown to visiting foundry buyers.
                </small>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-kpc-cobalt fw-semibold kpc-media-action-btn"
                onClick={() => openAddModal('HERO_BANNER')}
              >
                <span>+ Add Hero Banner</span>
              </button>
            </div>

            {heroAssets.length === 0 ? (
              <div className="p-4 text-center text-muted small bg-light border rounded">
                No hero banners added yet. Click &ldquo;+ Add Hero Banner&rdquo; above to add your first homepage banner.
              </div>
            ) : (
              <div className="row g-3">
                {heroAssets.map((item) => renderSectionAssetCard(item, false))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Product Photos */}
      {mediaSubTab === 'products' && (
        <div className="kpc-card p-3 p-md-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-3 mb-3">
            <div>
              <h5 className="fw-bold text-kpc-slate mb-0">Product Photos ({products.length})</h5>
              <small className="text-muted">
                Update product photos, choose the main catalogue image, or open full product details.
              </small>
            </div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              {onOpenAddCategory && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-slate fw-semibold kpc-media-action-btn"
                  onClick={onOpenAddCategory}
                >
                  <span>+ Add Category</span>
                </button>
              )}
              {onOpenAddProduct && (
                <button
                  type="button"
                  className="btn btn-sm btn-kpc-cobalt fw-semibold kpc-media-action-btn"
                  onClick={onOpenAddProduct}
                >
                  <span>+ Add New Product</span>
                </button>
              )}
            </div>
          </div>

          <div className="row g-3">
            {products.map((p) => {
              const images = p.images || [];
              const staged = stagedProductPhotos[p.id] || [];
              return (
                <div key={p.id} className="col-md-6 col-xl-4">
                  <div
                    className={`kpc-media-card ${dragProdId === p.id ? 'border-primary border-2 bg-light' : ''}`}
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
                        <div className="fw-bold text-kpc-slate">{p.name}</div>
                        <div className="small text-muted">{p.category_name || 'Pattern Tooling'}</div>
                      </div>
                      <span className="badge bg-light text-kpc-slate border text-nowrap">
                        {images.length} {images.length === 1 ? 'Photo' : 'Photos'}
                      </span>
                    </div>

                    {images.length === 0 ? (
                      <div className="p-3 text-center text-muted small bg-light border rounded mb-3">
                        No photos uploaded for this product yet.
                      </div>
                    ) : (
                      <div className="kpc-product-photo-grid mb-3">
                        {images.map((img) => (
                          <div
                            key={img.id}
                            className={`kpc-product-photo-tile ${img.is_primary ? 'is-main' : ''}`}
                          >
                            <div className="position-relative overflow-hidden rounded border bg-light" style={{ aspectRatio: '4 / 3' }}>
                              <img
                                src={img.image_url}
                                alt={img.alt_text || p.name}
                                className="w-100 h-100"
                                style={{ objectFit: 'cover' }}
                              />
                              {img.is_primary && (
                                <span className="position-absolute top-0 start-0 m-1 badge bg-kpc-cobalt" style={{ fontSize: '0.65rem' }}>
                                  ★ Main
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-kpc-cobalt kpc-media-action-btn w-100"
                              onClick={() => openEditProductPhotoModal(p, img)}
                            >
                              <i className="bi bi-pencil"></i>
                              <span>Edit / Replace</span>
                            </button>
                            <div className="d-flex align-items-center gap-1">
                              {!img.is_primary ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-secondary kpc-media-action-btn flex-grow-1"
                                  onClick={() => onSetPrimaryPhoto(p.id, img.id)}
                                >
                                  <span>★ Set Main</span>
                                </button>
                              ) : (
                                <span className="badge bg-light text-kpc-cobalt border flex-grow-1 py-2">
                                  ★ Main Photo
                                </span>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger kpc-media-action-btn"
                                onClick={() => onDeleteProductPhoto(p.id, img.id)}
                                title="Delete photo"
                                aria-label="Delete photo"
                              >
                                <i className="bi bi-trash"></i>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {staged.length > 0 && (
                      <div className="border rounded p-2 bg-light mb-3">
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="small fw-semibold text-kpc-slate">
                            Ready to upload ({staged.length})
                          </span>
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                            onClick={() => handleClearStagedProductPhotos(p.id)}
                          >
                            Clear
                          </button>
                        </div>
                        <div className="d-flex gap-2 overflow-auto mb-2">
                          {staged.map((st, idx) => (
                            <div key={idx} className="position-relative flex-shrink-0">
                              <img
                                src={st.previewUrl}
                                alt="Selected preview"
                                className="rounded border bg-white d-block"
                                style={{ width: '56px', height: '42px', objectFit: 'cover' }}
                              />
                              <button
                                type="button"
                                className="btn btn-danger btn-sm p-0 position-absolute top-0 end-0 d-flex align-items-center justify-content-center"
                                style={{ width: '16px', height: '16px', fontSize: '0.65rem', lineHeight: 1 }}
                                onClick={() => handleRemoveStagedProductPhoto(p.id, idx)}
                                title="Remove selected photo"
                                aria-label="Remove selected photo"
                              >
                                &times;
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === `prod-upload-${p.id}`}
                          className="btn btn-sm btn-kpc-amber w-100 fw-semibold kpc-media-action-btn"
                          onClick={() => handleConfirmStagedProductUpload(p)}
                        >
                          {busyId === `prod-upload-${p.id}`
                            ? 'Uploading...'
                            : `Upload ${staged.length} ${staged.length === 1 ? 'Photo' : 'Photos'}`}
                        </button>
                      </div>
                    )}

                    <div className="kpc-media-card-footer">
                      <label className="btn btn-sm btn-kpc-cobalt kpc-media-action-btn flex-grow-1 mb-0">
                        <span>+ Add Photos</span>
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
                      {onEditProduct && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-kpc-slate kpc-media-action-btn flex-grow-1"
                          onClick={() => onEditProduct(p)}
                        >
                          <i className="bi bi-pencil"></i>
                          <span>Edit Product Details</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 3: Shop-Floor & Machinery Photos */}
      {mediaSubTab === 'infrastructure' && (
        <div className="kpc-card p-3 p-md-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-3 mb-3">
            <div>
              <h5 className="fw-bold text-kpc-slate mb-0">
                Shop-Floor &amp; Machinery Photos ({infraAssets.length})
              </h5>
              <small className="text-muted">
                Showcase your CNC bays, woodworking machines, and inspection equipment.
              </small>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-kpc-cobalt fw-semibold kpc-media-action-btn"
              onClick={() => openAddModal('INFRASTRUCTURE')}
            >
              <span>+ Add Machinery Photo</span>
            </button>
          </div>

          {infraAssets.length === 0 ? (
            <div className="p-4 text-center text-muted small bg-light border rounded">
              No machinery photos added yet. Click &ldquo;+ Add Machinery Photo&rdquo; to upload one.
            </div>
          ) : (
            <div className="row g-3">
              {infraAssets.map((item) => renderSectionAssetCard(item, true))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Completed Work Gallery */}
      {mediaSubTab === 'portfolio' && (
        <div className="kpc-card p-3 p-md-4">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-bottom pb-3 mb-3">
            <div>
              <h5 className="fw-bold text-kpc-slate mb-0">
                Completed Work Gallery ({portfolioAssets.length})
              </h5>
              <small className="text-muted">
                Display finished foundry patterns, core boxes, and quality inspection results.
              </small>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-kpc-amber fw-semibold kpc-media-action-btn"
              onClick={() => openAddModal('PORTFOLIO_GALLERY')}
            >
              <span>+ Add Gallery Photo</span>
            </button>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
            <div className="d-flex flex-wrap gap-1">
              {['All', ...galleryCategories].map((c) => (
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
            {galleryFilterCatInputOpen ? (
              <div className="input-group input-group-sm" style={{ maxWidth: '250px' }}>
                <input
                  type="text"
                  className="form-control"
                  placeholder="New gallery category..."
                  value={newGalleryFilterCat}
                  onChange={(e) => setNewGalleryFilterCat(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (addCustomGalleryCategory(newGalleryFilterCat, (c) => setPortfolioCatFilter(c))) {
                        setNewGalleryFilterCat('');
                        setGalleryFilterCatInputOpen(false);
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-kpc-cobalt"
                  onClick={() => {
                    if (addCustomGalleryCategory(newGalleryFilterCat, (c) => setPortfolioCatFilter(c))) {
                      setNewGalleryFilterCat('');
                      setGalleryFilterCatInputOpen(false);
                    }
                  }}
                >
                  Add
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => {
                    setGalleryFilterCatInputOpen(false);
                    setNewGalleryFilterCat('');
                  }}
                >
                  &times;
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-outline-kpc-cobalt fw-semibold"
                onClick={() => setGalleryFilterCatInputOpen(true)}
              >
                + Add Category
              </button>
            )}
          </div>

          {visiblePortfolio.length === 0 ? (
            <div className="p-4 text-center text-muted small bg-light border rounded">
              No gallery photos in this category yet. Click &ldquo;+ Add Gallery Photo&rdquo; to add one.
            </div>
          ) : (
            <div className="row g-3">
              {visiblePortfolio.map((item) => renderSectionAssetCard(item, true))}
            </div>
          )}
        </div>
      )}

      {/* Spacious Add Photo Modal (Hero / Machinery / Gallery) */}
      {addModalSection && (() => {
        const meta = ADD_MODAL_META[addModalSection];
        return (
          <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
            <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
              <form noValidate onSubmit={handleCreateMedia} className="modal-content">
                <div className="modal-header bg-kpc-slate text-white">
                  <h5 className="modal-title fw-bold mb-0">{meta.heading}</h5>
                  <button type="button" className="btn-close btn-close-white" onClick={closeAddModal}></button>
                </div>
                <div className="modal-body d-grid gap-3">
                  {modalError && <div className="alert alert-danger py-2 small mb-0">{modalError}</div>}
                  <div>
                    <label className="form-label small fw-semibold mb-1">{meta.titleLabel}</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder={meta.titlePlaceholder}
                      value={addForm.title}
                      onChange={(e) => setAddForm({ ...addForm, title: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label small fw-semibold mb-1">{meta.specLabel}</label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder={meta.specPlaceholder}
                      value={addForm.subtitle_or_spec}
                      onChange={(e) => setAddForm({ ...addForm, subtitle_or_spec: e.target.value })}
                    />
                  </div>
                  {(addModalSection === 'INFRASTRUCTURE' || addModalSection === 'PORTFOLIO_GALLERY') && (
                    <div>
                      <div className="d-flex justify-content-between align-items-center mb-1">
                        <label className="form-label small fw-semibold mb-0">{meta.categoryLabel}</label>
                        {addModalSection === 'PORTFOLIO_GALLERY' && !modalCatInputOpen && (
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-0 text-kpc-cobalt text-decoration-none fw-semibold"
                            onClick={() => setModalCatInputOpen(true)}
                          >
                            + Add Category
                          </button>
                        )}
                      </div>
                      <select
                        className="form-select form-select-sm"
                        value={addForm.category_tag}
                        onChange={(e) => setAddForm({ ...addForm, category_tag: e.target.value })}
                      >
                        {(addModalSection === 'INFRASTRUCTURE' ? INFRA_BAY_TAGS : galleryCategories).map((tag) => (
                          <option key={tag} value={tag}>
                            {tag}
                          </option>
                        ))}
                      </select>
                      {addModalSection === 'PORTFOLIO_GALLERY' && modalCatInputOpen && (
                        <div className="input-group input-group-sm mt-2">
                          <input
                            type="text"
                            className="form-control"
                            placeholder="Custom gallery category..."
                            value={modalNewCatName}
                            onChange={(e) => setModalNewCatName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (
                                  addCustomGalleryCategory(modalNewCatName, (clean) =>
                                    setAddForm((prev) => ({ ...prev, category_tag: clean }))
                                  )
                                ) {
                                  setModalNewCatName('');
                                  setModalCatInputOpen(false);
                                }
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-kpc-cobalt"
                            onClick={() => {
                              if (
                                addCustomGalleryCategory(modalNewCatName, (clean) =>
                                  setAddForm((prev) => ({ ...prev, category_tag: clean }))
                                )
                              ) {
                                setModalNewCatName('');
                                setModalCatInputOpen(false);
                              }
                            }}
                          >
                            Add
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-secondary"
                            onClick={() => {
                              setModalCatInputOpen(false);
                              setModalNewCatName('');
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div>
                    <label className="form-label small fw-semibold mb-1">Choose Photo *</label>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.svg"
                      className="form-control form-control-sm"
                      onChange={(e) => handleAddModalFileChange(e.target.files[0])}
                      required
                    />
                    {addForm.previewUrl && (
                      <div className="mt-2 border rounded p-2 bg-light text-center">
                        <img
                          src={addForm.previewUrl}
                          alt="Selected preview"
                          className="rounded w-100"
                          style={{ height: '165px', objectFit: 'cover' }}
                        />
                      </div>
                    )}
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-sm btn-secondary" onClick={closeAddModal}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyId === `create-${addModalSection}`}
                    className="btn btn-sm btn-kpc-cobalt fw-semibold"
                  >
                    {busyId === `create-${addModalSection}` ? 'Saving...' : meta.submitLabel}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Unified Edit Photo Modal (Updates Image AND/OR Headline, Specs, Category, Visibility together) */}
      {editingAsset && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <form noValidate onSubmit={handleSaveEditModal} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold mb-0">
                  {editingAsset.section_key === 'HERO_BANNER' ? 'Edit Hero Banner' : 'Edit Photo & Details'}
                </h5>
                <button type="button" className="btn-close btn-close-white" onClick={closeUnifiedEditModal}></button>
              </div>
              <div className="modal-body d-grid gap-3">
                {modalError && <div className="alert alert-danger py-2 small mb-0">{modalError}</div>}
                <div className="border rounded p-2 bg-light text-center">
                  <img
                    src={editingAsset.newPreviewUrl || editingAsset.image_url}
                    alt={editingAsset.title}
                    className="rounded w-100"
                    style={{ height: '165px', objectFit: 'cover' }}
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Replace Photo (Optional)</label>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg"
                    className="form-control form-control-sm"
                    onChange={(e) => handleEditModalFileChange(e.target.files[0])}
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">
                    {editingAsset.section_key === 'HERO_BANNER' ? 'Banner Headline *' : 'Title *'}
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={editingAsset.title}
                    onChange={(e) => setEditingAsset({ ...editingAsset, title: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">
                    {editingAsset.section_key === 'HERO_BANNER' ? 'Subtitle / Tagline' : 'Description / Specs'}
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={editingAsset.subtitle_or_spec || ''}
                    onChange={(e) => setEditingAsset({ ...editingAsset, subtitle_or_spec: e.target.value })}
                  />
                </div>
                {editingAsset.section_key === 'PORTFOLIO_GALLERY' && (
                  <div>
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <label className="form-label small fw-semibold mb-0">Gallery Category</label>
                      {!modalCatInputOpen && (
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-kpc-cobalt text-decoration-none fw-semibold"
                          onClick={() => setModalCatInputOpen(true)}
                        >
                          + Add Category
                        </button>
                      )}
                    </div>
                    <select
                      className="form-select form-select-sm"
                      value={editingAsset.category_tag || galleryCategories[0]}
                      onChange={(e) => setEditingAsset({ ...editingAsset, category_tag: e.target.value })}
                    >
                      {galleryCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    {modalCatInputOpen && (
                      <div className="input-group input-group-sm mt-2">
                        <input
                          type="text"
                          className="form-control"
                          placeholder="Custom gallery category..."
                          value={modalNewCatName}
                          onChange={(e) => setModalNewCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (
                                addCustomGalleryCategory(modalNewCatName, (clean) =>
                                  setEditingAsset((prev) => ({ ...prev, category_tag: clean }))
                                )
                              ) {
                                setModalNewCatName('');
                                setModalCatInputOpen(false);
                              }
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-kpc-cobalt"
                          onClick={() => {
                            if (
                              addCustomGalleryCategory(modalNewCatName, (clean) =>
                                setEditingAsset((prev) => ({ ...prev, category_tag: clean }))
                              )
                            ) {
                              setModalNewCatName('');
                              setModalCatInputOpen(false);
                            }
                          }}
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={() => {
                            setModalCatInputOpen(false);
                            setModalNewCatName('');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {editingAsset.section_key === 'INFRASTRUCTURE' && (
                  <div>
                    <label className="form-label small fw-semibold mb-1">Workshop Area</label>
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
                  </div>
                )}
                <div className="form-check">
                  <input
                    id="editMediaVisibleCheck"
                    type="checkbox"
                    className="form-check-input"
                    checked={Boolean(editingAsset.is_active)}
                    onChange={(e) => setEditingAsset({ ...editingAsset, is_active: e.target.checked })}
                  />
                  <label className="form-check-label small fw-semibold" htmlFor="editMediaVisibleCheck">
                    Show this photo on the public website
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-sm btn-secondary" onClick={closeUnifiedEditModal}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === `edit-${editingAsset.id}`}
                  className="btn btn-sm btn-kpc-cobalt fw-semibold"
                >
                  {busyId === `edit-${editingAsset.id}` ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Replace Product Photo Modal */}
      {editingProdPhoto && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <form noValidate onSubmit={handleSaveProductPhotoEdit} className="modal-content">
              <div className="modal-header bg-kpc-slate text-white">
                <h5 className="modal-title fw-bold mb-0">
                  Edit / Replace Product Photo
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={closeEditProductPhotoModal}
                ></button>
              </div>
              <div className="modal-body d-grid gap-3">
                {modalError && <div className="alert alert-danger py-2 small mb-0">{modalError}</div>}
                <div className="small fw-semibold text-kpc-slate">
                  {editingProdPhoto.product.name}
                </div>
                <div className="border rounded p-2 bg-light text-center">
                  <img
                    src={editingProdPhoto.previewUrl || editingProdPhoto.image.image_url}
                    alt={editingProdPhoto.alt_text}
                    className="rounded w-100"
                    style={{ height: '165px', objectFit: 'cover' }}
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Replace Photo (Optional)</label>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.svg"
                    className="form-control form-control-sm"
                    onChange={(e) => handleProductPhotoReplacePick(e.target.files[0])}
                  />
                </div>
                <div>
                  <label className="form-label small fw-semibold mb-1">Photo Caption</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={editingProdPhoto.alt_text}
                    onChange={(e) =>
                      setEditingProdPhoto((prev) => ({ ...prev, alt_text: e.target.value }))
                    }
                  />
                </div>
                <div className="form-check">
                  <input
                    id="editProdPhotoPrimary"
                    type="checkbox"
                    className="form-check-input"
                    checked={editingProdPhoto.is_primary}
                    disabled={Boolean(editingProdPhoto.image?.is_primary)}
                    onChange={(e) =>
                      setEditingProdPhoto((prev) => ({ ...prev, is_primary: e.target.checked }))
                    }
                  />
                  <label className="form-check-label small fw-semibold" htmlFor="editProdPhotoPrimary">
                    {editingProdPhoto.image?.is_primary
                      ? 'Main Catalogue Photo (use another photo\u2019s \u2605 Set Main button to switch)'
                      : 'Set as Main Catalogue Photo'}
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={closeEditProductPhotoModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === `prod-img-${editingProdPhoto.image.id}`}
                  className="btn btn-sm btn-kpc-cobalt fw-semibold"
                >
                  {busyId === `prod-img-${editingProdPhoto.image.id}` ? 'Saving...' : 'Save Photo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
