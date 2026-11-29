import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { AdminNotification } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-notifications',
  imports: [DatePipe, TagModule, CardModule],
  templateUrl: './admin-notifications.component.html',
  styleUrl: './admin-notifications.component.scss',
})
export class AdminNotificationsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  rows: AdminNotification[] = [];
  error = '';

  constructor() {
    this.reload();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.reload());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  private reload() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminNotifications(token).subscribe({
      next: (response) => (this.rows = response.data ?? []),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load notifications.'),
    });
  }

  kindLabel(kind: string) {
    return kind.replaceAll('_', ' ');
  }

  kindSeverity(kind: string): 'success' | 'warn' | 'danger' | 'info' | 'secondary' {
    if (kind === 'subscription_expiry') return 'warn';
    if (kind === 'shop_suspended') return 'danger';
    return 'info';
  }
}
