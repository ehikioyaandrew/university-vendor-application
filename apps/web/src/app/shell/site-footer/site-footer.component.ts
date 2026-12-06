import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  template: `
    <footer class="site-footer" role="contentinfo">
      <div class="site-footer__inner">
        <p class="site-footer__brand">Oja campus market</p>
        <a routerLink="/signup" class="site-footer__cta">Open a stall →</a>
      </div>
    </footer>
  `,
  styles: `
    :host {
      display: contents;
    }

    .site-footer {
      position: fixed;
      inset-inline: 0;
      bottom: 0;
      z-index: 40;
      border-top: 1px solid var(--line);
      background: color-mix(in srgb, var(--surface-solid) 92%, transparent);
      backdrop-filter: blur(14px);
      padding-bottom: env(safe-area-inset-bottom, 0);
    }

    .site-footer__inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      width: min(1120px, calc(100% - 3rem));
      margin: 0 auto;
      padding: 0.875rem 0;
    }

    .site-footer__brand {
      margin: 0;
      font-size: 0.8125rem;
      font-weight: 600;
      color: var(--muted);
    }

    .site-footer__cta {
      font-size: 0.8125rem;
      font-weight: 800;
      color: var(--orange-deep);
      text-decoration: none;
      white-space: nowrap;
    }

    .site-footer__cta:hover {
      text-decoration: underline;
    }

    @media (max-width: 639px) {
      .site-footer__inner {
        width: min(1120px, calc(100% - 2rem));
      }
    }
  `,
})
export class SiteFooterComponent {}
