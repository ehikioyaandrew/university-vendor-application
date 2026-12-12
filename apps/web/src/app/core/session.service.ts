import { Injectable, inject } from '@angular/core';
import { AuthUser } from './models';
import { PosthogService } from './posthog.service';

const TOKEN = 'oja.jwt';
const USER = 'oja.user';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly posthog = inject(PosthogService);

  token(): string | null {
    return localStorage.getItem(TOKEN);
  }

  user(): AuthUser | null {
    const raw = localStorage.getItem(USER);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  }

  save(token: string, user: AuthUser) {
    localStorage.setItem(TOKEN, token);
    localStorage.setItem(USER, JSON.stringify(user));
    this.posthog.identify(user);
  }

  clear() {
    localStorage.removeItem(TOKEN);
    localStorage.removeItem(USER);
    this.posthog.reset();
  }

  /** Campus buyer (student) vs stall seller. */
  isBuyer() {
    const user = this.user();
    if (!user) return false;
    const role = typeof user.role === 'object' ? user.role?.type : undefined;
    if (role === 'customer') return true;
    if (role === 'authenticated' || role === 'oja_admin') return false;
    if (String(user.email || '').includes('@buyers.oja.local')) return true;
    // Social students land without the synthetic buyer email.
    return user.provider === 'google' || user.provider === 'facebook';
  }

  isSeller() {
    const user = this.user();
    if (!user || this.isBuyer()) return false;
    const role = typeof user.role === 'object' ? user.role?.type : undefined;
    return role === 'authenticated' || role === 'oja_admin' || !!this.token();
  }

  needsEmailVerification() {
    const user = this.user();
    if (!user || !this.isBuyer()) return false;
    if (user.provider === 'google' || user.provider === 'facebook') return false;
    return user.confirmed === false;
  }

  /** Real inbox — not the synthetic @oja.local placeholders. */
  hasRealEmail(email?: string | null) {
    const value = String(email || '')
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return false;
    return !(
      value.endsWith('@oja.local') ||
      value.endsWith('@buyers.oja.local') ||
      value.endsWith('@sellers.oja.local')
    );
  }

  needsProfile() {
    const user = this.user();
    if (!user || !this.isBuyer()) return false;
    if (this.needsEmailVerification()) return false;
    // Always re-check fields so legacy "complete" rows without photo/email still get nudged.
    if (!this.hasRealEmail(user.email)) return true;
    if (!user.avatar) return true;
    if (!user.displayName || String(user.displayName).trim().length < 2) return true;
    if (!user.phone || String(user.phone).replace(/\D/g, '').length < 10) return true;
    if (!user.university?.documentId) return true;
    return user.profileComplete === false;
  }

  /** Seller contact inbox for order / reset mail. */
  needsSellerContactEmail() {
    const user = this.user();
    if (!user || this.isBuyer()) return false;
    return !this.hasRealEmail(user.contactEmail);
  }

  campusId() {
    return this.user()?.university?.documentId || localStorage.getItem('oja.campus') || null;
  }

  rememberCampus(id: string | null | undefined) {
    if (id) localStorage.setItem('oja.campus', id);
  }
}
