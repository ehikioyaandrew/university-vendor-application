import { AfterViewInit, Component, DestroyRef, ElementRef, ViewChild, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { filter } from 'rxjs/operators';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { ThemeService } from '../../core/theme.service';
import { StallStore } from '../dash/stall.store';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, ButtonModule, AvatarModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
  host: { class: 'block min-h-screen' },
})
export class DashboardComponent implements AfterViewInit {
  readonly stall = inject(StallStore);
  readonly theme = inject(ThemeService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly router = inject(Router);
  @ViewChild('menuRail') private menuRail?: ElementRef<HTMLElement>;
  linkCopied = false;

  constructor() {
    if (this.session.isBuyer()) {
      void this.router.navigateByUrl('/account');
      return;
    }
    if (!this.stall.token) return;
    this.stall.load();
    this.realtime.connect();
    const off = this.realtime.onStallRefresh(() => this.stall.refreshLive());
    const timer = setInterval(() => this.stall.refreshLive(), 45000);
    const navSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(() => this.scrollActiveChip());
    inject(DestroyRef).onDestroy(() => {
      off();
      clearInterval(timer);
      navSub.unsubscribe();
      this.realtime.release();
    });
  }

  ngAfterViewInit() {
    this.scrollActiveChip();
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
    this.realtime.disconnect();
    this.session.clear();
    this.stall.shop = null;
    this.stall.book = null;
    this.stall.orders = [];
    this.router.navigateByUrl('/login');
  }

  private scrollActiveChip() {
    const rail = this.menuRail?.nativeElement;
    if (!rail) return;
    const active = rail.querySelector<HTMLElement>('.dash-chip.is-on');
    active?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }
}
