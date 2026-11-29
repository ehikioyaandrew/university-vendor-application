import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { AuditLogRow } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-audit',
  imports: [DatePipe, ButtonModule, CardModule, MessageModule, TableModule, TagModule],
  templateUrl: './admin-audit.component.html',
  styleUrl: './admin-audit.component.scss',
})
export class AdminAuditComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);

  rows: AuditLogRow[] = [];
  error = '';
  busy = false;

  constructor() {
    this.load();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.load());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.error = '';
    this.api.adminAuditLogs(token).subscribe({
      next: (response) => {
        this.busy = false;
        this.rows = response.data ?? [];
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'Could not load audit log.';
      },
    });
  }
}
