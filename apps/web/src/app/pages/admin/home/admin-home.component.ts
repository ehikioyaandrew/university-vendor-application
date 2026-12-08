import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { InputTextModule } from 'primeng/inputtext';
import { ProgressBarModule } from 'primeng/progressbar';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToolbarModule } from 'primeng/toolbar';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AdminOverview, SalesRange, ShopMoneyRow } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

@Component({
  selector: 'app-admin-home',
  imports: [
    FormsModule,
    DecimalPipe,
    DatePipe,
    RouterLink,
    AvatarModule,
    ButtonModule,
    CardModule,
    InputTextModule,
    ProgressBarModule,
    SelectButtonModule,
    TableModule,
    TagModule,
    ToolbarModule,
    DialogModule,
    FieldComponent,
  ],
  templateUrl: './admin-home.component.html',
  styleUrl: './admin-home.component.scss',
})
export class AdminHomeComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  overview: AdminOverview | null = null;
  rows: ShopMoneyRow[] = [];
  range: SalesRange = 'day';
  busy = false;
  query = '';
  shelfFilter: 'all' | 'pending' | 'opening' | 'live' | 'suspended' | 'expired' = 'all';
  bankOpen = false;
  bankRow: ShopMoneyRow | null = null;
  bankName = '';
  bankCode = '';
  accountName = '';
  accountNumber = '';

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

  get filtered() {
    const q = this.query.trim().toLowerCase();
    const list = this.rows.filter((row) => {
      if (this.shelfFilter !== 'all' && row.shelf !== this.shelfFilter) return false;
      if (!q) return true;
      return `${row.name} ${row.campus} ${row.spot} ${row.ownerName} ${row.ownerPhone}`.toLowerCase().includes(q);
    });
    if (this.shelfFilter === 'pending') {
      return [...list].sort((a, b) => Date.parse(a.createdAt || '') - Date.parse(b.createdAt || ''));
    }
    return list;
  }

  get pendingCount() {
    return this.overview?.pending ?? this.rows.filter((row) => row.shelf === 'pending').length;
  }

  setShelfFilter(shelf: typeof this.shelfFilter) {
    this.shelfFilter = shelf;
  }

  get topShare() {
    const top = this.rows[0]?.made ?? 0;
    const total = Math.max(1, this.overview?.made ?? top);
    return Math.min(100, Math.round((top / total) * 100));
  }

  setRange(range: SalesRange) {
    this.range = range;
    this.load();
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminOverview(token, this.range).subscribe({
      next: (response) => (this.overview = response.data),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load overview.'),
    });
    this.api.adminShopsMoney(token, this.range).subscribe({
      next: (response) => (this.rows = response.data ?? []),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load shop money.'),
    });
  }

  initial(name: string) {
    return (name?.[0] || '?').toUpperCase();
  }

  shelfSeverity(shelf: string): 'success' | 'warn' | 'danger' | 'secondary' | 'info' {
    if (shelf === 'live') return 'success';
    if (shelf === 'opening' || shelf === 'pending') return 'warn';
    if (shelf === 'suspended' || shelf === 'expired') return 'danger';
    return 'secondary';
  }

  barWidth(amount: number) {
    const max = Math.max(1, ...this.rows.map((row) => row.made));
    return `${Math.max(6, Math.round((amount / max) * 100))}%`;
  }

  suspend(row: ShopMoneyRow) {
    this.actStatus(row, 'suspended');
  }

  restore(row: ShopMoneyRow) {
    this.actStatus(row, 'live');
  }

  approve(row: ShopMoneyRow) {
    this.actStatus(row, 'live');
  }

  remind(row: ShopMoneyRow) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminRemind(token, row.documentId).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(`Reminder logged for ${row.name}.`);
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Reminder failed.');
      },
    });
  }

  waive(row: ShopMoneyRow) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api
      .adminSetSubscription(token, row.documentId, {
        subscriptionStatus: 'waived',
        subscriptionPlan: 'free',
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.notify.ok(`${row.name} is on a free waived plan.`);
          this.load();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not update subscription.');
        },
      });
  }

  expireInDays(row: ShopMoneyRow, days: number) {
    const token = this.session.token();
    if (!token) return;
    const ends = new Date(Date.now() + days * 86_400_000).toISOString();
    this.busy = true;
    this.api
      .adminSetSubscription(token, row.documentId, {
        subscriptionPlan: 'semester',
        subscriptionStatus: 'active',
        subscriptionEndsAt: ends,
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.notify.ok(`${row.name} subscription ends in ${days} day(s).`);
          this.load();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not update subscription.');
        },
      });
  }

  openBank(row: ShopMoneyRow) {
    this.bankRow = row;
    this.bankName = row.bankName || '';
    this.bankCode = '';
    this.accountName = '';
    this.accountNumber = row.accountNumber || '';
    this.bankOpen = true;
  }

  saveBank() {
    const token = this.session.token();
    if (!token || !this.bankRow) return;
    this.busy = true;
    this.api
      .adminSaveShopBank(token, this.bankRow.documentId, {
        bankName: this.bankName,
        bankCode: this.bankCode,
        accountName: this.accountName,
        accountNumber: this.accountNumber,
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.bankOpen = false;
          this.notify.ok(`Bank saved for ${this.bankRow?.name}.`);
          this.load();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save bank.');
        },
      });
  }

  syncSquad(row: ShopMoneyRow) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminSyncShopSquad(token, row.documentId).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(`${row.name} linked on Squad.`);
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(
          err?.error?.error?.message || 'Could not sync Squad sub-merchant. Save bank + enable Squad first.',
        );
      },
    });
  }

  forceLive(row: ShopMoneyRow) {
    this.setOpen(row, { mode: 'force_live' }, `${row.name} is live on the shelf now.`);
  }

  extendSetup(row: ShopMoneyRow, days = 1) {
    this.setOpen(row, { mode: 'extend', days }, `${row.name} countdown extended by ${days} day(s).`);
  }

  resetSetup(row: ShopMoneyRow) {
    this.setOpen(row, { mode: 'reset_setup' }, `${row.name} reset to a fresh 24h setup window.`);
  }

  private setOpen(
    row: ShopMoneyRow,
    input: { mode: 'force_live' | 'extend' | 'reset_setup'; days?: number },
    success: string,
  ) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminSetShopOpen(token, row.documentId, input).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(success);
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update stall countdown.');
      },
    });
  }

  private actStatus(row: ShopMoneyRow, status: 'pending' | 'live' | 'suspended') {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminSetShopStatus(token, row.documentId, status).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(
          status === 'suspended'
            ? `${row.name} suspended.`
            : status === 'pending'
              ? `${row.name} marked pending.`
              : `${row.name} approved / live.`,
        );
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update shop status.');
      },
    });
  }
}
