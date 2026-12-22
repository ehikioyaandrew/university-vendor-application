import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { PosthogService } from './posthog.service';
import { SessionService } from './session.service';

type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/**
 * - `ios-install`: iPhone/iPad in the browser; alerts only work after Add to Home Screen.
 * - `blocked`: the user said no; only browser site settings can undo it.
 */
export type AlertsState = 'unsupported' | 'ios-install' | 'off' | 'on' | 'blocked';

const DISMISSED = 'oja.alerts.dismissed';

@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly posthog = inject(PosthogService);
  private readonly base = environment.apiUrl;
  private registration: Promise<ServiceWorkerRegistration | null> = Promise.resolve(null);
  private installEvent: InstallPromptEvent | null = null;
  private syncedToken: string | null = null;
  private started = false;

  readonly state = signal<AlertsState>('unsupported');
  readonly canInstall = signal(false);
  /** Running as the app, or this browser already has Oja installed (Chrome/Edge only can tell). */
  readonly installed = signal(false);
  readonly dismissed = signal(localStorage.getItem(DISMISSED) === '1');
  readonly busy = signal(false);

  init() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installEvent = event as InstallPromptEvent;
      this.canInstall.set(!this.installed());
    });
    window.addEventListener('appinstalled', () => {
      this.installEvent = null;
      this.installed.set(true);
      this.canInstall.set(false);
      this.posthog.capture('app_installed');
    });
    void this.detectInstalled();

    if ('serviceWorker' in navigator) {
      this.registration = navigator.serviceWorker.register('/sw.js').catch(() => null);
    }
    void this.refresh();
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => void this.syncIfGranted());
  }

  private async detectInstalled() {
    if (this.isStandalone()) {
      this.installed.set(true);
      return;
    }
    const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> };
    try {
      const apps = (await nav.getInstalledRelatedApps?.()) || [];
      if (apps.length) {
        this.installed.set(true);
        this.canInstall.set(false);
      }
    } catch {
      // Not supported (Firefox, Safari): fall back to the browser's own install check.
    }
  }

  isIos() {
    const ua = navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  isStandalone() {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  }

  private supported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }

  async refresh() {
    if (this.isIos() && !this.isStandalone()) {
      this.state.set('ios-install');
      return;
    }
    if (!this.supported()) {
      this.state.set('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      this.state.set('blocked');
      return;
    }
    const registration = await this.registration;
    const subscription = await registration?.pushManager.getSubscription().catch(() => null);
    this.state.set(Notification.permission === 'granted' && subscription ? 'on' : 'off');
  }

  /** Must run from a tap: browsers only show the permission prompt for a user gesture. */
  async enable(): Promise<string | null> {
    const token = this.session.token();
    if (!token) return 'Log in first to turn on alerts.';
    if (!this.supported()) return 'This browser cannot show Oja alerts.';
    this.busy.set(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        await this.refresh();
        return permission === 'denied'
          ? 'Alerts are blocked. Allow notifications for Oja in your browser settings.'
          : 'Alerts stay off for now.';
      }
      await this.subscribeAndSave(token);
      this.posthog.capture('order_alerts_enabled', { installed: this.isStandalone() });
      return null;
    } catch (error) {
      return (error as { error?: { error?: { message?: string } } })?.error?.error?.message ||
        (error as Error)?.message ||
        'Could not turn on alerts.';
    } finally {
      this.busy.set(false);
      await this.refresh();
    }
  }

  async disable() {
    const token = this.session.token();
    const registration = await this.registration;
    const subscription = await registration?.pushManager.getSubscription().catch(() => null);
    if (subscription) {
      if (token) {
        await firstValueFrom(
          this.http.post(`${this.base}/api/push/unsubscribe`, { endpoint: subscription.endpoint }, { headers: this.auth(token) }),
        ).catch(() => undefined);
      }
      await subscription.unsubscribe().catch(() => undefined);
    }
    this.syncedToken = null;
    await this.refresh();
  }

  async sendTest() {
    const token = this.session.token();
    if (!token) return;
    await firstValueFrom(this.http.post(`${this.base}/api/push/test`, {}, { headers: this.auth(token) }));
  }

  async install() {
    const event = this.installEvent;
    if (!event) return;
    await event.prompt();
    const choice = await event.userChoice.catch(() => null);
    this.installEvent = null;
    this.canInstall.set(false);
    this.posthog.capture('app_install_prompt', { outcome: choice?.outcome || 'unknown' });
  }

  dismiss() {
    localStorage.setItem(DISMISSED, '1');
    this.dismissed.set(true);
  }

  /** Re-link this device after a login (permission already granted, so no prompt). */
  private async syncIfGranted() {
    const token = this.session.token();
    if (!token || token === this.syncedToken) return;
    if (!this.supported() || Notification.permission !== 'granted') return;
    this.syncedToken = token;
    try {
      await this.subscribeAndSave(token);
    } catch {
      // Next enable() tap retries and shows the reason.
    }
    await this.refresh();
  }

  private async subscribeAndSave(token: string) {
    const registration = await this.registration;
    if (!registration) throw new Error('Could not start Oja alerts on this browser.');
    const key = await this.publicKey();
    if (!key) throw new Error('Alerts are not switched on for Oja yet.');

    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(key),
    });
    await firstValueFrom(
      this.http.post(`${this.base}/api/push/subscribe`, { subscription: subscription.toJSON() }, { headers: this.auth(token) }),
    );
    this.syncedToken = token;
  }

  private async publicKey() {
    const res = await firstValueFrom(
      this.http.get<{ data: { publicKey: string | null } }>(`${this.base}/api/push/public-key`, {
        headers: new HttpHeaders({ 'X-Skip-Loading': '1' }),
      }),
    );
    return res.data?.publicKey || null;
  }

  private auth(token: string) {
    return new HttpHeaders({ Authorization: `Bearer ${token}`, 'X-Skip-Loading': '1' });
  }
}

function base64UrlToBytes(value: string) {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null, key: string) {
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = base64UrlToBytes(key);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
