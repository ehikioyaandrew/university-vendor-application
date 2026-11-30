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
