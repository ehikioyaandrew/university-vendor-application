import { Injectable, inject } from '@angular/core';
import { AuthUser } from './models';
import { PosthogService } from './posthog.service';
import { forgetPushDevice } from './push-device';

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
    forgetPushDevice(this.token());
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

  needsProfile() {
    const user = this.user();
    if (!user || !this.isBuyer()) return false;
    if (this.needsEmailVerification()) return false;
    if (user.profileComplete === false) return true;
    if (user.profileComplete === true) return false;
    return !user.university?.documentId || !user.displayName || !user.phone || !user.avatar;
  }

  /** Profile campus only — not the guest pick in localStorage. */
  profileCampusId() {
    return this.user()?.university?.documentId || null;
  }

  campusId() {
    return this.profileCampusId() || localStorage.getItem('oja.campus') || null;
  }

  rememberCampus(id: string | null | undefined) {
    if (id) localStorage.setItem('oja.campus', id);
  }
}
