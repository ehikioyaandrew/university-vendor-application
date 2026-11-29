import { Component, DestroyRef, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { SessionService } from '../../core/session.service';
import { StallStore } from '../dash/stall.store';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, ButtonModule, AvatarModule],
  templateUrl: './dashboard.component.html',
  host: { class: 'block min-h-screen' },
})
export class DashboardComponent {
  readonly stall = inject(StallStore);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  linkCopied = false;

  constructor() {
    if (!this.stall.token) return;
    this.stall.load();
    const timer = setInterval(() => this.stall.refreshLive(), 8000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  get sellerName() {
    return this.session.user()?.displayName || this.session.user()?.username || this.stall.shop?.name || 'Seller';
  }

  get initial() {
    return (this.sellerName[0] || 'O').toUpperCase();
  }

  get publicUrl() {
    const id = this.stall.shop?.documentId;
    if (!id || typeof window === 'undefined') return '';
    return `${window.location.origin}/shops/${id}`;
  }

  async copyPublicLink() {
    const url = this.publicUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.linkCopied = true;
      setTimeout(() => (this.linkCopied = false), 2000);
    } catch {
      this.linkCopied = false;
    }
  }

  openLogin() {
    this.router.navigateByUrl('/login');
  }

  logout() {
    this.session.clear();
    this.stall.shop = null;
    this.stall.book = null;
    this.stall.orders = [];
    this.router.navigateByUrl('/login');
  }
}
