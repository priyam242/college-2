export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_CAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateCadFiles(fileList) {
  const arr = Array.from(fileList || []);
  for (const f of arr) {
    if (f.size > MAX_CAD_BYTES) {
      const mb = (f.size / (1024 * 1024)).toFixed(2);
      throw new Error(
        `File "${f.name}" (${mb} MB) exceeds the 10 MB upload limit. Paste a Google Drive / OneDrive / WeTransfer CAD link below instead.`
      );
    }
  }
  return arr;
}

export async function compressImageFile(file, { maxWidth = 1600, quality = 0.82 } = {}) {
  if (!file) return null;
  if (file.size > 12 * 1024 * 1024) {
    throw new Error(`Image "${file.name}" is too large (>12 MB). Please select an image under 2 MB.`);
  }
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.svg') || file.type === 'image/svg+xml') {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`SVG "${file.name}" exceeds the 2 MB image limit.`);
    }
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not read image "${file.name}".`));
      el.src = objectUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (file.size > MAX_IMAGE_BYTES) {
        throw new Error(`Image "${file.name}" exceeds the 2 MB limit.`);
      }
      return file;
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outType = 'image/webp';
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outType, quality));
    if (!blob) {
      if (file.size > MAX_IMAGE_BYTES) {
        throw new Error(`Image "${file.name}" exceeds the 2 MB limit.`);
      }
      return file;
    }

    const useCompressed = blob.size < file.size || file.size > MAX_IMAGE_BYTES || img.width > maxWidth;
    const chosen = useCompressed ? blob : file;
    if (chosen.size > MAX_IMAGE_BYTES) {
      throw new Error(`Image "${file.name}" still exceeds 2 MB after compression. Choose a smaller photo.`);
    }
    if (!useCompressed) return file;
    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.webp`, { type: outType, lastModified: Date.now() });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressImageFiles(fileList, opts = {}) {
  const files = Array.from(fileList || []);
  const out = [];
  for (const f of files) {
    out.push(await compressImageFile(f, opts));
  }
  return out;
}
