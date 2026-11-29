import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToolbarModule } from 'primeng/toolbar';
import { ApiService } from '../../../core/api.service';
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
    MessageModule,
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

  peek: AdminPeek | null = null;
  range: SalesRange = 'day';
  error = '';
  note = '';
  busy = false;
  shopId = '';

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
    this.error = '';
    this.api.adminPeekShop(token, this.shopId, this.range).subscribe({
      next: (response) => (this.peek = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not open seller view.'),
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

  approve() {
    const token = this.session.token();
    if (!token || !this.shopId) return;
    this.busy = true;
    this.error = '';
    this.api.adminSetShopStatus(token, this.shopId, 'live').subscribe({
      next: () => {
        this.busy = false;
        this.note = 'Stall approved and live on the market.';
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'Could not approve stall.';
      },
    });
  }
}
