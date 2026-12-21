import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, HostListener, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { Order, orderCheckoutUrl, orderPayRef, paidOnline } from '../../../core/models';
import { PosthogService } from '../../../core/posthog.service';
import { PhotoComponent } from '../../../shell/photo/photo.component';
import { FieldComponent } from '../../../ui/field/field.component';
import { StallStore } from '../stall.store';

const swatches = ['#ff6a00', '#0f766e', '#1d4e89', '#b54708', '#344054', '#9a3412'];

@Component({
  selector: 'app-dash-orders',
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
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
  filter: 'all' | 'cash' | 'transfer' | 'paystack' | 'owed' = 'all';
  stage: 'all' | 'placed' | 'accepted' | 'preparing' | 'ready' | 'collected' = 'all';
  dateRange: 'day' | 'week' | 'month' | 'all' = 'day';
  draftFilter: typeof this.filter = 'all';
  draftStage: typeof this.stage = 'all';
  draftDate: typeof this.dateRange = 'day';
  filtersOpen = false;
  selectedId = '';
  payEmail = '';
  pickupCode = '';
  busy = false;
  readonly filters = [
    { id: 'all' as const, label: 'All' },
    { id: 'cash' as const, label: 'Cash' },
    { id: 'transfer' as const, label: 'Transfer' },
    { id: 'paystack' as const, label: 'Paystack' },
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

  get filterSummary() {
    const date = this.dates.find((row) => row.id === this.dateRange)?.label || 'Today';
    if (this.dateRange === 'day' && this.filter === 'all' && this.stage === 'all') return 'Showing today';
    const pay = this.filter === 'all' ? '' : this.filters.find((row) => row.id === this.filter)?.label || '';
    const stage = this.stage === 'all' ? '' : this.stages.find((row) => row.id === this.stage)?.label || '';
    return [date, pay, stage].filter(Boolean).join(' · ');
  }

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
      // Old online sales were stored as 'squad' — they count as Paystack/online.
      if (this.filter === 'paystack') return paidOnline(order.paymentMethod);
      return order.paymentMethod === this.filter;
    });
  }

  openFilters() {
    this.draftDate = this.dateRange;
    this.draftFilter = this.filter;
    this.draftStage = this.stage;
    this.filtersOpen = true;
  }

  closeFilters() {
    this.filtersOpen = false;
  }

  clearDraftFilters() {
    this.draftDate = 'day';
    this.draftFilter = 'all';
    this.draftStage = 'all';
  }

  applyFilters() {
    this.dateRange = this.draftDate;
    this.filter = this.draftFilter;
    this.stage = this.draftStage;
    this.filtersOpen = false;
    this.syncSelection();
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.filtersOpen) this.closeFilters();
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
    if (order.documentId !== this.selectedId) this.pickupCode = '';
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

  payLabel(order: Order) {
    if (order.paymentMethod === 'cash') return 'Cash';
    if (order.paymentMethod === 'transfer') return 'Transfer';
    if (paidOnline(order.paymentMethod)) return 'Paystack';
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

  get pickupDigits() {
    return this.pickupCode.replace(/\D/g, '');
  }

  canHandOver(order: Order) {
    if (order.fulfillment === 'delivery') return false;
    if (order.status === 'collected' || order.status === 'cancelled') return false;
    if (order.fulfillmentStatus === 'collected' || order.fulfillmentStatus === 'cancelled') return false;
    return order.status === 'paid' || order.fulfillmentStatus === 'ready';
  }

  collect(order: Order) {
    const pickupCode = this.pickupDigits;
    if (order.hasPickupCode && pickupCode.length < 6) {
      this.notify.fail('Enter the 6-digit pickup code the buyer shows.');
      return;
    }
    this.save(order, {
      status: 'collected',
      fulfillmentStatus: 'collected',
      ...(pickupCode ? { pickupCode } : {}),
      ...(order.paymentMethod === 'cash' || order.paymentMethod === 'transfer'
        ? { paymentMethod: order.paymentMethod }
        : {}),
    });
  }

  handToRunner(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    const pickupCode = this.pickupCode.trim();
    if (pickupCode.replace(/\D/g, '').length < 4) {
      this.notify.fail('Enter the pickup code the runner shows.');
      return;
    }
    this.busy = true;
    this.api.handoffToRunner(token, order.documentId, pickupCode).subscribe({
      next: () => {
        this.busy = false;
        this.pickupCode = '';
        this.notify.ok('Handed to runner — buyer will confirm drop-off.');
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not hand off to runner.');
      },
    });
  }

  resolveIssue(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.resolveOrderIssue(token, order.documentId).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok('Problem marked resolved.');
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not resolve that problem.');
      },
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
    if (value === 'ready') return order.fulfillment === 'delivery' ? 'Ready for runner' : 'Ready';
    if (value === 'out_for_delivery') return 'With runner';
    if (value === 'delivered') return 'Delivered';
    if (value === 'collected') return 'Collected';
    if (value === 'cancelled') return 'Cancelled';
    return value;
  }

  payRef(order: Order) {
    return orderPayRef(order);
  }

  checkoutUrl(order: Order) {
    return orderCheckoutUrl(order);
  }

  startPaystack(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    const email = (this.payEmail || order.buyerEmail || '').trim();
    if (!email || !email.includes('@')) {
      this.notify.fail('Enter the buyer email for Paystack checkout.');
      return;
    }
    this.busy = true;
    // Open the tab during the tap; a tab opened after the API reply gets popup-blocked.
    const tab = window.open('', '_blank');
    const callbackUrl = `${window.location.origin}/dashboard/orders`;
    this.api.payWithPaystack(token, order.documentId, { email, callbackUrl }).subscribe({
      next: (response) => {
        this.busy = false;
        this.selectedId = order.documentId;
        this.stall.refreshLive();
        const url = response.meta?.checkoutUrl || orderCheckoutUrl(response.data);
        if (!url) {
          tab?.close();
          this.notify.fail('Paystack did not return a checkout link. Try again.');
          return;
        }
        if (tab) {
          tab.opener = null;
          tab.location.href = url;
          this.notify.ok('Paystack checkout opened in a new tab for the buyer.');
        } else {
          this.notify.info('Your browser blocked the new tab. Tap Reopen link.');
        }
      },
      error: (err) => {
        this.busy = false;
        tab?.close();
        this.notify.fail(err?.error?.error?.message || 'Could not start Paystack checkout.');
      },
    });
  }

  verifyPaystack(order: Order) {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.verifyPaystack(token, order.documentId, orderPayRef(order) || undefined).subscribe({
      next: () => {
        this.busy = false;
        this.selectedId = order.documentId;
        this.notify.ok('Paystack payment verified.');
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not verify Paystack payment.');
      },
    });
  }

  openCheckout(order: Order) {
    const url = orderCheckoutUrl(order);
    if (url && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener');
    }
  }

  private save(
    order: Order,
    input: {
      status?: Order['status'];
      fulfillmentStatus?: Order['fulfillmentStatus'];
      paymentMethod?: 'cash' | 'transfer';
      pickupCode?: string;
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
        if (input.status === 'collected') {
          this.pickupCode = '';
          this.notify.ok('Code matched. Order collected.');
        }
        this.stall.refreshLive();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update that order.');
      },
    });
  }
}
