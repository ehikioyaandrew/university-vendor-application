import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { CampusRequest } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-waitlist',
  imports: [DatePipe, ButtonModule, CardModule, TableModule, RouterLink],
  templateUrl: './admin-waitlist.component.html',
  styleUrl: './admin-waitlist.component.scss',
})
export class AdminWaitlistComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  rows: CampusRequest[] = [];
  busy = false;

  constructor() {
    this.reload();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.reload());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get openCount() {
    return this.rows.filter((row) => row.status === 'open' || row.status === 'contacted').length;
  }

  intentLabel(intent: CampusRequest['intent']) {
    if (intent === 'sell') return 'Sell';
    if (intent === 'both') return 'Buy & sell';
    return 'Buy';
  }

  reload() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminCampusRequests(token).subscribe({
      next: (response) => (this.rows = response.data ?? []),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load campus waitlist.'),
    });
  }

  setStatus(row: CampusRequest, status: CampusRequest['status']) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminSetCampusRequestStatus(token, row.documentId, status).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(`Marked ${row.schoolName} as ${status}.`);
        this.reload();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update waitlist status.');
      },
    });
  }
}
