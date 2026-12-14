import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { SessionService } from '../../../core/session.service';

type InboxRow = {
  orderId: string;
  orderCode: string | null;
  buyerName?: string;
  lastBody: string | null;
  lastAt: string | null;
  senderRole: string | null;
};

@Component({
  selector: 'app-dash-messages',
  imports: [RouterLink, DatePipe],
  templateUrl: './messages.component.html',
  styleUrl: './messages.component.scss',
})
export class DashMessagesComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);

  rows: InboxRow[] = [];
  loading = true;

  constructor() {
    this.reload();
  }

  reload() {
    const token = this.session.token();
    if (!token) {
      this.loading = false;
      return;
    }
    this.api.stallMessageInbox(token).subscribe({
      next: (res) => {
        this.rows = res.data || [];
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.notify.fail(err?.error?.error?.message || 'Could not load inbox.');
      },
    });
  }
}
