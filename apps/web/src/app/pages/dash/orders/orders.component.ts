import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { Order } from '../../../core/models';
import { PosthogService } from '../../../core/posthog.service';
import { PhotoComponent } from '../../../shell/photo/photo.component';
import { FieldComponent } from '../../../ui/field/field.component';
import { StallStore } from '../stall.store';

const swatches = ['#ff6a00', '#0f766e', '#1d4e89', '#b54708', '#344054', '#9a3412'];

@Component({
  selector: 'app-dash-orders',
  imports: [
    FormsModule,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectButtonModule,
    TagModule,
    PhotoComponent,
    FieldComponent,
  ],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.scss',
})
export class DashOrdersComponent {
  readonly stall = inject(StallStore);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);
  filter: 'all' | 'cash' | 'transfer' | 'squad' | 'owed' = 'all';
  stage: 'all' | 'placed' | 'accepted' | 'preparing' | 'ready' | 'collected' = 'all';
  dateRange: 'day' | 'week' | 'month' | 'all' = 'day';
  selectedId = '';
  squadEmail = '';
  busy = false;
  readonly filters = [
    { id: 'all' as const, label: 'All' },
    { id: 'cash' as const, label: 'Cash' },
    { id: 'transfer' as const, label: 'Transfer' },
    { id: 'squad' as const, label: 'Squad' },
    { id: 'owed' as const, label: 'Owing' },
  ];
  readonly stages = [
    { id: 'all' as const, label: 'Any stage' },
    { id: 'placed' as const, label: 'Placed' },
    { id: 'accepted' as const, label: 'Accepted' },
    { id: 'preparing' as const, label: 'Preparing' },
    { id: 'ready' as const, label: 'Ready' },
    { id: 'collected' as const, label: 'Collected' },
  ];
  readonly dates = [
    { id: 'day' as const, label: 'Today' },
    { id: 'week' as const, label: 'This week' },
    { id: 'month' as const, label: 'This month' },
    { id: 'all' as const, label: 'All time' },
  ];

  get visible() {
    const from = this.rangeStart();
    return this.stall.orders.filter((order) => {
      if (order.status === 'cancelled') return false;
      if (from) {
        const at = new Date(order.createdAt || order.paidAt || 0).getTime();
        if (!at || at < from) return false;
      }
      if (this.stage !== 'all' && (order.fulfillmentStatus || 'placed') !== this.stage) return false;
      if (this.filter === 'all') return true;
      if (this.filter === 'owed') return order.status === 'owed';
      return order.paymentMethod === this.filter;
    });
  }

  setStage(stage: typeof this.stage) {
    this.stage = stage;
    this.syncSelection();
  }

  get selected(): Order | null {
    return this.visible.find((order) => order.documentId === this.selectedId) || this.visible[0] || null;
  }

  private rangeStart() {
    if (this.dateRange === 'all') return 0;
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    if (this.dateRange === 'week') {
      const day = (start.getDay() + 6) % 7; // Monday start
      start.setDate(start.getDate() - day);
    } else if (this.dateRange === 'month') {
      start.setDate(1);
    }
    return start.getTime();
  }

  private syncSelection() {
    const still = this.visible.some((order) => order.documentId === this.selectedId);
    if (!still) this.selectedId = this.visible[0]?.documentId || '';
  }

  setFilter(id: typeof this.filter) {
    this.filter = id;
    this.syncSelection();
  }

  setDateRange(id: typeof this.dateRange) {
    this.dateRange = id;
    this.syncSelection();
  }

  select(order: Order) {
    this.selectedId = order.documentId;
  }

  itemName(order: Order) {
    return order.product?.name || 'Custom sale';
  }

  initial(name: string) {
    return (name?.trim()?.[0] || '?').toUpperCase();
  }

  swatch(name: string) {
    let hash = 0;
    for (const char of name || 'Oja') hash = (hash + char.charCodeAt(0) * 17) % 997;
    return swatches[hash % swatches.length];
  }

  paySeverity(order: Order): 'success' | 'info' | 'warn' | 'secondary' {
    if (order.paymentMethod === 'cash') return 'success';
    if (order.paymentMethod === 'transfer' || order.paymentMethod === 'squad') return 'info';
    if (order.status === 'owed') return 'warn';
    return 'secondary';
  }

  payLabel(order: Order) {
    if (order.paymentMethod === 'cash') return 'Cash';
    if (order.paymentMethod === 'transfer') return 'Transfer';
    if (order.paymentMethod === 'squad') return 'Squad';
    if (order.status === 'owed') return 'Owing';
    return 'Untagged';
  }

  statusLabel(order: Order) {
    if (order.status === 'owed') return 'Still owing';
    if (order.status === 'paid') return 'Paid · not collected';
    if (order.status === 'collected') return 'Collected';
    return order.status;
  }

  settleCash(order: Order) {
    this.save(order, { status: 'paid', paymentMethod: 'cash' });
  }

  settleTransfer(order: Order) {
    this.save(order, { status: 'paid', paymentMethod: 'transfer' });
  }

  tagCash(order: Order) {
    this.save(order, { paymentMethod: 'cash' });
  }

  tagTransfer(order: Order) {
    this.save(order, { paymentMethod: 'transfer' });
  }

  accept(order: Order) {
    this.save(order, { fulfillmentStatus: 'accepted' });
  }

  preparing(order: Order) {
    this.save(order, { fulfillmentStatus: 'preparing' });
  }

  ready(order: Order) {
    this.save(order, { fulfillmentStatus: 'ready' });
  }

  collect(order: Order) {
    this.save(order, {
      status: 'collected',
      fulfillmentStatus: 'collected',
      ...(order.paymentMethod ? { paymentMethod: order.paymentMethod } : {}),
    });
  }

  cancel(order: Order) {
    if (order.status === 'collected' || order.fulfillmentStatus === 'collected') return;
    this.save(order, { status: 'cancelled', fulfillmentStatus: 'cancelled' });
  }

  fulfillmentLabel(order: Order) {
    const value = order.fulfillmentStatus || 'placed';
    if (value === 'placed') return 'Placed';
    if (value === 'accepted') return 'Accepted';
    if (value === 'preparing') return 'Preparing';
    if (value === 'ready') return 'Ready';
    if (value === 'collected') return 'Collected';
    if (value === 'cancelled') return 'Cancelled';
    return value;
  }

  startSquad(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    const email = (this.squadEmail || order.buyerEmail || '').trim();
    if (!email || !email.includes('@')) {
      this.notify.fail('Enter the buyer email for Squad checkout.');
      return;
    }
    this.busy = true;
    this.api.payWithSquad(token, order.documentId, { email }).subscribe({
      next: (response) => {
        this.busy = false;
        this.selectedId = order.documentId;
        this.notify.ok('Squad checkout ready — open the link for the buyer.');
        this.stall.refreshLive();
        const url = response.meta?.checkoutUrl || response.data?.squadCheckoutUrl;
        if (url && typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not start Squad checkout.');
      },
    });
  }

  verifySquad(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.verifySquad(token, order.documentId, order.squadRef || undefined).subscribe({
      next: () => {
        this.busy = false;
        this.selectedId = order.documentId;
        this.notify.ok('Squad payment verified.');
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not verify Squad payment.');
      },
    });
  }

  openCheckout(order: Order) {
    if (order.squadCheckoutUrl && typeof window !== 'undefined') {
      window.open(order.squadCheckoutUrl, '_blank', 'noopener');
    }
  }

  private save(
    order: Order,
    input: {
      status?: Order['status'];
      fulfillmentStatus?: Order['fulfillmentStatus'];
      paymentMethod?: 'cash' | 'transfer' | 'squad';
    },
  ) {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.settleOrder(token, order.documentId, input).subscribe({
      next: () => {
        this.busy = false;
        this.posthog.capture('order_status_updated', {
          status: input.status,
          fulfillment_status: input.fulfillmentStatus,
          payment_method: input.paymentMethod,
          amount: order.amount,
        });
        this.selectedId = order.documentId;
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update that order.');
      },
    });
  }
}
