import { Component, DestroyRef, inject, signal } from '@angular/core';

const CHECK_EVERY_MS = 5 * 60 * 1000;
const MAIN_BUNDLE = /main-[A-Za-z0-9]+\.js/;

/** Shows "new version" after a deploy by comparing this tab's main bundle with the live index.html. */
@Component({
  selector: 'app-update-banner',
  templateUrl: './update-banner.component.html',
  styleUrl: './update-banner.component.scss',
})
export class UpdateBannerComponent {
  readonly ready = signal(false);
  private readonly running = currentBundle();
  private lastCheck = 0;

  constructor() {
    // Dev server bundles have no hash, so there is nothing to compare.
    if (!this.running || typeof window === 'undefined') return;
    const timer = window.setInterval(() => void this.check(), CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - this.lastCheck > 60_000) void this.check();
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  refresh() {
    window.location.reload();
  }

  private async check() {
    if (this.ready()) return;
    this.lastCheck = Date.now();
    try {
      const res = await fetch(`/index.html?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const live = (await res.text()).match(MAIN_BUNDLE)?.[0];
      if (live && live !== this.running) this.ready.set(true);
    } catch {
      // Offline or mid-deploy; try again next round.
    }
  }
}

function currentBundle() {
  if (typeof document === 'undefined') return null;
  for (const script of Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'))) {
    const hit = script.getAttribute('src')?.match(MAIN_BUNDLE)?.[0];
    if (hit) return hit;
  }
  return null;
}
