import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AdminNotification } from '../../../core/models';
import { AlertsCardComponent } from '../../../ui/alerts-card/alerts-card.component';
import { StallStore } from '../stall.store';

@Component({
  selector: 'app-dash-notifications',
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, TextareaModule, AlertsCardComponent],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.scss',
})
export class DashNotificationsComponent {
  readonly stall = inject(StallStore);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  rows: AdminNotification[] = [];
  feedback = '';
  feedbackBusy = false;
  loading = true;

  constructor() {
    this.reload(true);
    const off = this.stall.onLive(() => this.reload(false, true));
    inject(DestroyRef).onDestroy(() => off());
  }

  reload(markRead = false, quiet = false) {
    const token = this.stall.token;
    if (!token) return;
    if (!quiet) this.loading = true;
    this.api.myNotifications(token, quiet).subscribe({
      next: (response) => {
        this.rows = response.data ?? [];
        this.loading = false;
        this.stall.unreadNotifications =
          response.meta?.unread ?? this.rows.filter((row) => !row.readAt).length;
        const unreadIds = this.rows.filter((row) => !row.readAt).map((row) => row.documentId);
        if (markRead && unreadIds.length) {
          this.stall.markNotificationsRead();
          const now = new Date().toISOString();
          this.rows = this.rows.map((row) => ({
            ...row,
            readAt: row.readAt || now,
          }));
          this.stall.unreadNotifications = 0;
        }
      },
      error: (err) => {
        this.loading = false;
        if (!quiet) this.notify.fail(err?.error?.error?.message || 'Could not load notifications.');
      },
    });
  }

  kindLabel(kind: string) {
    if (kind === 'new_order') return 'Order';
    if (kind === 'subscription_expiry') return 'Subscription';
    if (kind === 'shop_suspended') return 'Suspended';
    if (kind === 'manual') return 'Message';
    return kind || 'Note';
  }

  kindSeverity(kind: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    if (kind === 'new_order') return 'warn';
    if (kind === 'shop_suspended') return 'danger';
    if (kind === 'subscription_expiry') return 'warn';
    if (kind === 'manual') return 'info';
    return 'secondary';
  }

  isOrderNote(row: AdminNotification) {
    return row.kind === 'new_order';
  }

  sendFeedback() {
    const token = this.stall.token;
    const message = this.feedback.trim();
    if (!token || message.length < 8) {
      this.notify.fail('Describe the issue in a short sentence for Fola.');
      return;
    }
    this.feedbackBusy = true;
    this.api.submitAiFeedback(token, message).subscribe({
      next: (response) => {
        this.feedbackBusy = false;
        this.feedback = '';
        this.notify.ok(response.data.summary || 'Thanks — Fola handled it automatically.');
      },
      error: (err) => {
        this.feedbackBusy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not send feedback.');
      },
    });
  }
}
