import { Injectable, NgZone, inject } from '@angular/core';
import posthog from 'posthog-js';
import { environment } from '../../environments/environment';
import { AuthUser } from './models';

/**
 * Product analytics for Oja web (pageviews, funnels, session replay).
 * Feeds PostHog → Doop page insights once the project is connected in Integrations.
 * No-ops when posthogKey is empty so local/dev builds stay quiet.
 */
@Injectable({ providedIn: 'root' })
export class PosthogService {
  private readonly zone = inject(NgZone);
  private ready = false;

  constructor() {
    this.init();
  }

  private init() {
    const key = String(environment.posthogKey || '').trim();
    // Empty key is intentional for test / local-off; skip init quietly.
    if (!key) return;

    this.zone.runOutsideAngular(() => {
      posthog.init(key, {
        api_host: environment.posthogHost || 'https://us.i.posthog.com',
        defaults: '2025-11-30',
        // Angular SPA: capture route changes, not only the first load.
        capture_pageview: 'history_change',
        capture_pageleave: true,
        persistence: 'localStorage+cookie',
        // Structured logs: only lines sent through PosthogService.log() are exported.
        // captureConsoleLogs stays off so the app's existing console output is not forwarded.
        logs: {
          serviceName: 'oja-web',
          environment: environment.name,
        },
      });
      this.ready = true;
    });
  }

  /** Call after login / session restore so people (not anonymous) show in PostHog. */
  identify(user: AuthUser | null | undefined) {
    if (!this.ready || !user?.id) return;
    const role =
      typeof user.role === 'object' ? user.role?.type : typeof user.role === 'string' ? user.role : undefined;
    posthog.identify(String(user.id), {
      email: user.email || undefined,
      username: user.username || undefined,
      display_name: user.displayName || undefined,
      role,
      provider: user.provider || undefined,
      campus: user.university?.name || undefined,
      campus_id: user.university?.documentId || undefined,
    });
  }

  reset() {
    if (!this.ready) return;
    posthog.reset();
  }

  /** Sends an uncaught exception to PostHog error tracking. Never throws. */
  captureException(error: unknown) {
    if (!this.ready) return;
    try {
      posthog.captureException(error);
    } catch {
      // Analytics must never break the app.
    }
  }

  /** Sends a structured log line to PostHog Logs. Never throws; keep attributes free of PII and secrets. */
  log(
    message: string,
    attributes?: Record<string, string | number | boolean>,
    level: 'debug' | 'info' | 'warn' | 'error' = 'info',
  ) {
    if (!this.ready) return;
    try {
      posthog.logger[level](message, attributes);
    } catch {
      // Logging must never break the app.
    }
  }

  capture(event: string, properties?: Record<string, unknown>) {
    if (!this.ready) return;
    posthog.capture(event, properties);
  }
}
