import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { ToolbarModule } from 'primeng/toolbar';
import { ApiService } from '../../../core/api.service';
import { AdminPayoutRequest, FeeLedger, Order, SalesRange } from '../../../core/models';
import { NotifyService } from '../../../core/notify.service';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-fees',
  imports: [
    FormsModule,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    CardModule,
    MessageModule,
    SelectButtonModule,
    TableModule,
    ToolbarModule,
  ],
  templateUrl: './admin-fees.component.html',
  styleUrl: './admin-fees.component.scss',
})
export class AdminFeesComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  ledger: FeeLedger | null = null;
  payouts: AdminPayoutRequest[] = [];
  issues: Order[] = [];
  issueBusy = '';
  range: SalesRange = 'day';
  error = '';
  payoutBusy = '';

  ranges = [
    { id: 'day' as const, label: 'Today' },
    { id: 'week' as const, label: 'This week' },
    { id: 'month' as const, label: 'This month' },
  ];

  constructor() {
    this.load();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.load());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  setRange(range: SalesRange) {
    this.range = range;
    this.load();
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.error = '';
    this.api.adminFeeLedger(token, this.range).subscribe({
      next: (response) => (this.ledger = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load fee ledger.'),
    });
    this.api.adminWalletPayouts(token).subscribe({
      next: (response) => (this.payouts = response.data ?? []),
      error: () => (this.payouts = []),
    });
    this.api.adminOrderIssues(token).subscribe({
      next: (response) => (this.issues = response.data ?? []),
      error: () => (this.issues = []),
    });
  }

  resolveIssue(id: string) {
    const token = this.session.token();
    if (!token) return;
    this.issueBusy = id;
    this.api.adminResolveOrderIssue(token, id).subscribe({
      next: () => {
        this.issueBusy = '';
        this.notify.ok('Problem marked resolved.');
        this.load();
      },
      error: (err) => {
        this.issueBusy = '';
        this.notify.fail(err?.error?.error?.message || 'Could not resolve that problem.');
      },
    });
  }

  refundIssue(id: string) {
    const token = this.session.token();
    if (!token) return;
    this.issueBusy = id;
    this.api.adminRefundOrder(token, id).subscribe({
      next: () => {
        this.issueBusy = '';
        this.notify.ok('Order refunded.');
        this.load();
      },
      error: (err) => {
        this.issueBusy = '';
        this.notify.fail(err?.error?.error?.message || 'Could not refund that order.');
      },
    });
  }

  settle(id: string, decision: 'paid' | 'cancelled') {
    const token = this.session.token();
    if (!token) return;
    this.payoutBusy = id;
    this.api.adminSettleWalletPayout(token, id, decision).subscribe({
      next: () => {
        this.payoutBusy = '';
        this.notify.ok(decision === 'paid' ? 'Payout marked paid.' : 'Payout cancelled.');
        this.load();
      },
      error: (err) => {
        this.payoutBusy = '';
        this.notify.fail(err?.error?.error?.message || 'Could not settle payout.');
      },
    });
  }
}
