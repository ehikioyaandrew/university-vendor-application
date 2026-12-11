import { environment } from '../../environments/environment';

export interface MediaAsset {
  id?: number;
  documentId?: string;
  url?: string;
  alternativeText?: string | null;
  name?: string;
}

export function assetUrl(file?: MediaAsset | null): string | null {
  const url = file?.url;
  if (!url) return null;
  return resolveMediaPath(url);
}

/** Market thumbnail: cover photo, or the first gallery photo when no cover was set. */
export function productPhoto(product?: { image?: MediaAsset | null; gallery?: MediaAsset[] | null } | null) {
  const cover = assetUrl(product?.image);
  if (cover) return cover;
  const first = (product?.gallery || []).find((shot) => shot?.url);
  return assetUrl(first || null);
}

/** Resolve Strapi/CDN paths; leave static web assets like `/hero/…` relative. */
export function resolveMediaPath(url?: string | null): string | null {
  const path = String(url || '').trim();
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('/media') || path.startsWith('/uploads')) {
    return `${environment.apiUrl}${path}`;
  }
  return path;
}
