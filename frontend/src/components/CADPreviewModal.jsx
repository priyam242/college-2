import React, { useEffect, useState } from 'react';
import { getTabAuth } from '../services/api';

/**
 * Interactive CAD & Technical Drawing Preview Modal
 * - Previews .png, .jpg, .jpeg, .svg images and .pdf documents inline via authenticated blob URL
 * - Offers one-click download for .step, .stp, .stl, .dwg, .dxf or any CAD file
 */
export default function CADPreviewModal({ doc, rfqTitle, onClose }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const ext = (doc?.file_ext || '').toLowerCase();
  const isImage = ['.png', '.jpg', '.jpeg', '.svg', '.webp'].includes(ext);
  const isPdf = ext === '.pdf';
  const canPreview = isImage || isPdf;

  useEffect(() => {
    if (!doc || !canPreview) {
      setBlobUrl(null);
      return;
    }
    let active = true;
    let createdUrl = null;
    setLoading(true);
    setError('');

    const { token } = getTabAuth();
    fetch(`/api/rfqs/documents/${doc.id}/download?preview=true`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => {
        if (!res.ok) throw new Error('Unable to load CAD preview');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [doc?.id, canPreview]);

  if (!doc) return null;

  const handleDownload = async () => {
    const { token } = getTabAuth();
    const res = await fetch(`/api/rfqs/documents/${doc.id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.file_name || `kpc_cad_${doc.id}${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="modal d-block no-print"
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(11, 19, 43, 0.75)', zIndex: 1065 }}
    >
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg">
          <div className="modal-header bg-kpc-slate text-white">
            <div>
              <h5 className="modal-title fw-bold mb-0">
                <i className="bi bi-file-earmark-ruled text-info me-2"></i>
                CAD / Drawing Inspector
              </h5>
              <small className="text-white-50 font-mono">
                {rfqTitle ? `${rfqTitle} — ` : ''}{doc.file_name} ({(doc.file_size_bytes / 1024).toFixed(1)} KB)
              </small>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
          </div>
          <div className="modal-body bg-light text-center p-4">
            {loading && (
              <div className="py-5 text-muted">
                <div className="spinner-border text-kpc-cobalt mb-2"></div>
                <div>Rendering technical drawing preview...</div>
              </div>
            )}
            {error && <div className="alert alert-danger">{error}</div>}
            {!loading && !error && canPreview && blobUrl && isImage && (
              <img
                src={blobUrl}
                alt={doc.file_name}
                className="img-fluid rounded border shadow-sm bg-white"
                style={{ maxHeight: '62vh', objectFit: 'contain' }}
              />
            )}
            {!loading && !error && canPreview && blobUrl && isPdf && (
              <iframe
                src={blobUrl}
                title={doc.file_name}
                className="w-100 rounded border bg-white"
                style={{ height: '62vh' }}
              />
            )}
            {!canPreview && (
              <div className="py-5 px-3 bg-white rounded border">
                <i className="bi bi-box display-3 text-kpc-cobalt"></i>
                <h5 className="fw-bold mt-3 text-kpc-slate">3D CAD Binary / Exchange File ({ext.toUpperCase()})</h5>
                <p className="text-muted small mb-3">
                  Browser preview is supported natively for <code>.png</code>, <code>.jpg</code>, <code>.svg</code>, and <code>.pdf</code> blueprints.
                  Download this CAD model directly into SolidWorks, Mastercam, AutoCAD, or Fusion 360.
                </p>
                <div className="badge bg-kpc-cobalt font-mono px-3 py-2">{doc.file_name}</div>
              </div>
            )}
          </div>
          <div className="modal-footer bg-white">
            <button className="btn btn-kpc-cobalt btn-sm" onClick={handleDownload}>
              <i className="bi bi-download me-1"></i>Download Original File ({ext.toUpperCase()})
            </button>
            <button className="btn btn-outline-secondary btn-sm" onClick={onClose}>
              Close Preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
