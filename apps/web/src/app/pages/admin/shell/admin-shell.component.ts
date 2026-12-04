import { Component, DestroyRef, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { AdminShellStore } from './admin-shell.store';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ButtonModule, AvatarModule],
  templateUrl: './admin-shell.component.html',
  styleUrl: './admin-shell.component.scss',
})
export class AdminShellComponent {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  readonly shell = inject(AdminShellStore);

  /** Bumped on admin:refresh so child pages can react via input if needed. */
  pulseAt = 0;

  constructor() {
    if (!this.session.token()) return;
    this.shell.refreshBadges();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => {
      this.pulseAt = Date.now();
      this.shell.refreshBadges();
    });
    const offHero = this.realtime.onHeroRefresh(() => {
      this.pulseAt = Date.now();
    });
    inject(DestroyRef).onDestroy(() => {
      off();
      offHero();
      this.realtime.release();
    });
  }

  get ready() {
    return !!this.session.token();
  }

  get name() {
    return this.session.user()?.displayName || this.session.user()?.email || 'Admin';
  }

  get initial() {
    return (this.name[0] || 'O').toUpperCase();
  }

  logout() {
    this.realtime.disconnect();
    this.session.clear();
    this.router.navigateByUrl('/ops/login');
  }
}
