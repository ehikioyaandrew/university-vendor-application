import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToolbarModule } from 'primeng/toolbar';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AdminPeek, SalesRange } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-peek',
  imports: [
    FormsModule,
    DecimalPipe,
    DatePipe,
    RouterLink,
    AvatarModule,
    ButtonModule,
    CardModule,
    InputTextModule,
    PasswordModule,
    SelectButtonModule,
    TableModule,
    TagModule,
    ToolbarModule,
  ],
  templateUrl: './admin-peek.component.html',
  styleUrl: './admin-peek.component.scss',
})
export class AdminPeekComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  peek: AdminPeek | null = null;
  range: SalesRange = 'day';
  busy = false;
  shopId = '';
  newSellerPassword = '';

  ranges = [
    { id: 'day' as const, label: 'Today' },
    { id: 'week' as const, label: 'This week' },
    { id: 'month' as const, label: 'This month' },
  ];

  constructor() {
    this.shopId = this.route.snapshot.paramMap.get('id') || '';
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
    if (!token || !this.shopId) return;
    this.api.adminPeekShop(token, this.shopId, this.range).subscribe({
      next: (response) => (this.peek = response.data),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not open seller view.'),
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

  get canApprove() {
    return this.peek?.shop?.status === 'pending' || this.peek?.shop?.shelf === 'pending';
  }

  resetSellerPassword() {
    const token = this.session.token();
    const password = this.newSellerPassword.trim();
    if (!token || !this.shopId) return;
    if (password.length < 6) {
      this.notify.fail('New password must be at least 6 characters.');
      return;
    }
    this.busy = true;
    this.api.adminResetSellerPassword(token, this.shopId, password).subscribe({
      next: (response) => {
        this.busy = false;
        this.newSellerPassword = '';
        this.notify.ok(response.data?.message || 'Seller password updated.');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not reset seller password.');
      },
    });
  }

  approve() {
    const token = this.session.token();
    if (!token || !this.shopId) return;
    this.busy = true;
    this.api.adminSetShopStatus(token, this.shopId, 'live').subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok('Stall approved and live on the market.');
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not approve stall.');
      },
    });
  }
}
