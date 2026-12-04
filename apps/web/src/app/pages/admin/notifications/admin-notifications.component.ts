import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { AdminNotification } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { AdminShellStore } from '../shell/admin-shell.store';

@Component({
  selector: 'app-admin-notifications',
  imports: [DatePipe, TagModule, CardModule, ButtonModule],
  templateUrl: './admin-notifications.component.html',
  styleUrl: './admin-notifications.component.scss',
})
export class AdminNotificationsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly shell = inject(AdminShellStore);
  rows: AdminNotification[] = [];
  error = '';
  marking = false;

  constructor() {
    this.reload(true);
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.reload(false));
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get unreadCount() {
    return this.rows.filter((row) => !row.adminReadAt).length;
  }

  private reload(markRead: boolean) {
    const token = this.session.token();
    if (!token) return;
    this.api.adminNotifications(token).subscribe({
      next: (response) => {
        this.rows = response.data ?? [];
        this.shell.unreadNotifications =
          response.meta?.unread ?? this.rows.filter((row) => !row.adminReadAt).length;
        if (markRead && this.unreadCount > 0) {
          this.markAllRead(true);
        }
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load notifications.'),
    });
  }

  markAllRead(silent = false) {
    const token = this.session.token();
    if (!token || this.marking) return;
    this.marking = true;
    this.api.adminMarkNotificationsRead(token).subscribe({
      next: () => {
        const now = new Date().toISOString();
        this.rows = this.rows.map((row) => ({
          ...row,
          adminReadAt: row.adminReadAt || now,
        }));
        this.shell.unreadNotifications = 0;
        this.marking = false;
        if (!silent) this.error = '';
      },
      error: (err) => {
        this.marking = false;
        if (!silent) {
          this.error = err?.error?.error?.message || 'Could not mark notifications as read.';
        }
      },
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
