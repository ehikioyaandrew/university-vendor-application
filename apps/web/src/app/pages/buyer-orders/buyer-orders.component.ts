import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ApiService } from '../../core/api.service';
import { assetUrl, productPhoto } from '../../core/media';
import { NotifyService } from '../../core/notify.service';
import { Order, OrderItem, Product, orderCheckoutUrl, orderPayRef, paidCallbackUrl } from '../../core/models';
import { isRealPayEmail, readPayEmail, savePayEmail } from '../../core/pay-email';
import { PosthogService } from '../../core/posthog.service';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { AlertsCardComponent } from '../../ui/alerts-card/alerts-card.component';

type VendorOption = { label: string; value: string };

@Component({
  selector: 'app-buyer-orders',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    AlertsCardComponent,
    RouterLink,
    FormsModule,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    DatePickerModule,
    DialogModule,
    SelectModule,
  ],
  templateUrl: './buyer-orders.component.html',
  styleUrl: './buyer-orders.component.scss',
})
export class BuyerOrdersComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);
  orders: Order[] = [];
  email = '';
  needEmail = false;
  busyId = '';
  focusPayId = '';
  expandedRows: Record<string, boolean> = {};
  dateFrom: Date | null = null;
  dateTo: Date | null = null;
  vendorId: string | null = '';
  vendorOptions: VendorOption[] = [{ label: 'All stalls', value: '' }];
  rateStars: Record<string, number> = {};
  rateComment: Record<string, string> = {};
  issueReason: Record<string, string> = {};
  issueNote: Record<string, string> = {};
  dropoffCode: Record<string, string> = {};
  readonly issueReasons = [
    { value: 'missing', label: 'Missing item' },
    { value: 'wrong', label: 'Wrong item' },
    { value: 'not_handed', label: 'Not handed over' },
    { value: 'other', label: 'Other' },
  ];

  issueLabel(reason?: string | null) {
    return this.issueReasons.find((row) => row.value === reason)?.label || reason || 'problem';
  }
  rated = new Set<string>();
  feedback = '';
  feedbackBusy = false;
  filterOpen = false;
  private knownStatus = new Map<string, string>();
  private verifyingReturn = false;

  constructor() {
    const nav = this.router.getCurrentNavigation();
    const fresh =
      (nav?.extras?.state as { freshOrders?: Order[] } | undefined)?.freshOrders ||
      (history.state as { freshOrders?: Order[] } | null)?.freshOrders;
    if (fresh?.length) {
      this.orders = fresh;
      this.rememberStatuses(fresh);
      this.hydrateThumbs(fresh);
    }

    this.focusPayId =
      this.route.snapshot.queryParamMap.get('pay') ||
      this.route.snapshot.queryParamMap.get('paid') ||
      '';
    if (this.focusPayId) this.expandedRows = { [this.focusPayId]: true };
    this.email = this.rememberedEmail();
    this.reload(() => this.afterOrdersLoad());

    const onVisible = () => {
      if (document.visibilityState === 'visible') this.reload();
    };
    document.addEventListener('visibilitychange', onVisible);

    if (!this.session.token()) return;
    this.realtime.connect();
    const off = this.realtime.onOrderPulse((payload) => this.onSocketOrder(payload));
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisible);
      off();
      this.realtime.release();
    });
  }

  /** Paystack rejects synthetic @oja.local accounts — need a real inbox. */
  private isRealEmail(value: string) {
    return isRealPayEmail(value);
  }

  private rememberedEmail() {
    const saved = readPayEmail();
    if (this.isRealEmail(saved)) return saved.trim();
    const account = this.session.user()?.email || '';
    if (this.isRealEmail(account)) return account.trim();
    return '';
  }

  private resolvePayEmail(order: Order) {
    const candidates = [
      this.email,
      order.buyerEmail || '',
      readPayEmail(),
      this.session.user()?.email || '',
    ];
    return candidates.map((v) => String(v || '').trim()).find((v) => this.isRealEmail(v)) || '';
  }

  onEmailChange(value: string) {
    this.email = value;
    this.needEmail = false;
    savePayEmail(value);
  }

  private statusKey(order: Order) {
    return `${order.status}|${order.fulfillmentStatus || 'placed'}`;
  }

  private rememberStatuses(list: Order[]) {
    for (const order of list) {
      this.knownStatus.set(order.documentId, this.statusKey(order));
    }
  }

  private onSocketOrder(payload?: { reason?: string; order?: unknown }) {
    const incoming = payload?.order as Order | undefined;
    if (incoming?.documentId) {
      const prev = this.knownStatus.get(incoming.documentId);
      const next = this.statusKey(incoming);
      if (prev && prev !== next) {
        const stall = incoming.shop?.name || 'Stall';
        const code = incoming.code || incoming.documentId.slice(0, 8);
        if (incoming.fulfillmentStatus === 'ready') {
          this.notify.ok(
            incoming.fulfillment === 'delivery'
              ? `${stall} marked ${code} Ready — a campus runner can claim it.`
              : `${stall} marked ${code} Ready — go collect.`,
          );
        } else if (incoming.fulfillmentStatus === 'out_for_delivery') {
          this.notify.ok(`${code} is with a runner — confirm drop-off with the code they show.`);
        } else if (incoming.fulfillmentStatus === 'delivered') {
          this.notify.ok(`${code} delivered. Enjoy.`);
        } else if (incoming.status === 'paid' || payload?.reason === 'order:paid') {
          this.notify.ok(`${code} is paid.`);
        } else if (incoming.status === 'collected' || incoming.fulfillmentStatus === 'collected') {
          this.notify.ok(`${code} collected. Enjoy.`);
        } else if (incoming.status === 'cancelled' || incoming.fulfillmentStatus === 'cancelled') {
          this.notify.warn(`${code} was cancelled.`);
        } else {
          this.notify.info(`${stall} updated ${code} → ${this.fulfillmentLabel(incoming)}.`);
        }
      }
    } else if (payload?.reason === 'order:updated' || payload?.reason === 'order:paid') {
      this.notify.info('An order was updated.');
    }
    this.reload();
  }

  private afterOrdersLoad() {
    try {
      sessionStorage.removeItem('oja.pendingSquad'); // old key, just clear it
    } catch {
      /* ignore */
    }

    if (!this.email) {
      const fromOrder = this.orders.map((o) => o.buyerEmail || '').find((v) => this.isRealEmail(v));
      if (fromOrder) {
        this.email = fromOrder;
        savePayEmail(fromOrder);
      }
    }

    const params = this.route.snapshot.queryParamMap;
    const paidId = params.get('paid') || '';
    const ref = params.get('transaction_ref') || params.get('reference') || '';
    const target =
      (paidId
        ? this.orders.find((o) => o.documentId === paidId && o.status === 'owed')
        : undefined) ||
      (ref ? this.orders.find((o) => orderPayRef(o) === ref && o.status === 'owed') : undefined);

    if (paidId) {
      this.focusPayId = paidId;
      this.expandedRows = { ...this.expandedRows, [paidId]: true };
    }

    if (target && orderPayRef(target) && !this.verifyingReturn) {
      this.verifyingReturn = true;
      this.verify(target, true, () => {
        this.verifyingReturn = false;
      });
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {},
        replaceUrl: true,
      });
    }
  }

  get filteredOrders() {
    const from = this.dateFrom
      ? new Date(this.dateFrom.getFullYear(), this.dateFrom.getMonth(), this.dateFrom.getDate())
      : null;
    const to = this.dateTo
      ? new Date(this.dateTo.getFullYear(), this.dateTo.getMonth(), this.dateTo.getDate(), 23, 59, 59, 999)
      : null;
    return [...this.orders]
      .filter((order) => {
        if (this.vendorId && order.shop?.documentId !== this.vendorId) return false;
        const created = order.createdAt ? new Date(order.createdAt) : null;
        if (from && created && created < from) return false;
        if (to && created && created > to) return false;
        return true;
      })
      .sort((a, b) => {
        const rank = (o: Order) => (o.status === 'owed' ? 0 : o.status === 'paid' ? 1 : 2);
        const byStatus = rank(a) - rank(b);
        if (byStatus) return byStatus;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
  }

  get spendTotal() {
    return this.filteredOrders
      .filter((o) => o.status === 'paid' || o.status === 'collected')
      .reduce((sum, o) => sum + Number(o.amount || 0) + this.buyerFee(o), 0);
  }

  get spendByVendor() {
    const map = new Map<string, { id: string; name: string; total: number; orders: number }>();
    for (const order of this.filteredOrders) {
      if (order.status !== 'paid' && order.status !== 'collected') continue;
      const id = order.shop?.documentId || 'stall';
      const name = order.shop?.name || 'Stall';
      const row = map.get(id) || { id, name, total: 0, orders: 0 };
      row.total += Number(order.amount || 0) + this.buyerFee(order);
      row.orders += 1;
      map.set(id, row);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }

  filterVendor(id: string) {
    this.vendorId = this.vendorId === id ? '' : id;
  }

  buyerFee(order: Order) {
    if (order.feePaidBy === 'buyer') return Number(order.platformFee || 0);
    return 0;
  }

  itemLabel(order: Order) {
    if (order.items?.length) {
      if (order.items.length === 1) {
        const line = order.items[0];
        return `${line.name}${line.quantity > 1 ? ` ×${line.quantity}` : ''}`;
      }
      return `${order.items[0].name} +${order.items.length - 1}`;
    }
    if (order.product?.name) {
      return `${order.product.name}${Number(order.quantity || 1) > 1 ? ` ×${order.quantity}` : ''}`;
    }
    return 'Order';
  }

  private thumbCache = new Map<string, string>();

  lineThumb(line: OrderItem) {
    const id = line.product?.documentId;
    if (id && this.thumbCache.has(id)) return this.thumbCache.get(id)!;
    return productPhoto(line.product);
  }

  productThumb(order: Order) {
    const ids = [
      ...(order.items || []).map((line) => line.product?.documentId),
      order.product?.documentId,
    ].filter(Boolean) as string[];
    for (const id of ids) {
      if (this.thumbCache.has(id)) return this.thumbCache.get(id)!;
    }
    const fromLines = order.items?.map((line) => productPhoto(line.product)).find(Boolean);
    return fromLines || productPhoto(order.product);
  }

  /** Staging history often omits product.image — pull thumbs from product endpoint. */
  private hydrateThumbs(orders: Order[]) {
    const missing = new Set<string>();
    for (const order of orders) {
      const consider = (product?: Product | null) => {
        if (!product?.documentId) return;
        if (productPhoto(product) || this.thumbCache.has(product.documentId)) return;
        missing.add(product.documentId);
      };
      consider(order.product);
      for (const line of order.items || []) consider(line.product);
    }
    if (!missing.size) return;
    forkJoin(
      [...missing].map((id) =>
        this.api.product(id).pipe(
          map((res) => ({ id, url: productPhoto(res.data) })),
          catchError(() => of({ id, url: null as string | null })),
        ),
      ),
    ).subscribe((rows) => {
      let changed = false;
      for (const row of rows) {
        if (!row.url) continue;
        this.thumbCache.set(row.id, row.url);
        changed = true;
      }
      if (changed) this.orders = [...this.orders];
    });
  }

  orderRowState(order: Order) {
    if (order.status === 'owed') return 'owed';
    if (order.status === 'cancelled') return 'cancelled';
    if (order.fulfillmentStatus === 'ready') return 'ready';
    if (order.status === 'collected' || order.fulfillmentStatus === 'collected') return 'collected';
    return 'paid';
  }

  orderRef(order: Order) {
    return orderPayRef(order);
  }

  orderLink(order: Order) {
    return orderCheckoutUrl(order);
  }

  payAmountLabel(order: Order) {
    const total = Number(order.amount || 0) + this.buyerFee(order);
    return `Pay ₦${total.toLocaleString('en-NG')} with Paystack`;
  }

  isExpanded(order: Order) {
    return !!this.expandedRows[order.documentId];
  }

  toggleExpand(order: Order) {
    const id = order.documentId;
    const next = { ...this.expandedRows };
    if (next[id]) delete next[id];
    else next[id] = true;
    this.expandedRows = next;
  }

  expandOrder(order: Order) {
    this.expandedRows = { ...this.expandedRows, [order.documentId]: true };
  }

  get filtersActive() {
    return !!(this.dateFrom || this.dateTo || this.vendorId);
  }

  clearFilters() {
    this.dateFrom = null;
    this.dateTo = null;
    this.vendorId = '';
  }

  reportIssue(order: Order) {
    const token = this.session.token();
    if (!token) return;
    this.busyId = order.documentId;
    this.api
      .reportOrderIssue(token, order.documentId, {
        reason: this.issueReason[order.documentId] || 'missing',
        note: this.issueNote[order.documentId] || '',
      })
      .subscribe({
        next: () => {
          this.busyId = '';
          this.notify.ok('Problem reported. Oja can review this order.');
          this.reload();
        },
        error: (err) => {
          this.busyId = '';
          this.notify.fail(err?.error?.error?.message || 'Could not send that report.');
        },
      });
  }

  reload(done?: () => void) {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in as a student to see your orders.');
      void this.router.navigate(['/buy'], { queryParams: { next: '/orders' } });
      return;
    }
    this.api.orderHistory(token).subscribe({
      next: (response) => {
        this.orders = response.data ?? [];
        this.rememberStatuses(this.orders);
        this.hydrateThumbs(this.orders);
        const vendors = new Map<string, string>();
        for (const order of this.orders) {
          if (order.shop?.documentId) vendors.set(order.shop.documentId, order.shop.name || 'Stall');
        }
        this.vendorOptions = [
          { label: 'All stalls', value: '' },
          ...[...vendors.entries()]
            .map(([value, label]) => ({ value, label }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        ];
        if (this.focusPayId) this.expandedRows = { ...this.expandedRows, [this.focusPayId]: true };
        done?.();
      },
      error: (err) => {
        const msg = err?.error?.error?.message || 'Could not load orders.';
        this.notify.fail(
          /forbidden/i.test(String(msg))
            ? 'Sign in as a buyer to see My orders (seller Dash login cannot load this list yet).'
            : msg,
        );
        done?.();
      },
    });
  }

  canRate(order: Order) {
    return order.status === 'collected' && !this.rated.has(order.documentId);
  }

  statusLabel(order: Order) {
    if (order.status === 'owed') return 'Awaiting payment';
    if (order.status === 'cancelled') return 'Cancelled';
    // Payment axis stays Paid once money cleared — pickup status is the other chip.
    if (order.status === 'paid' || order.status === 'collected') return 'Paid';
    return order.status;
  }

  showFulfillmentChip(order: Order) {
    const pay = this.statusLabel(order).toLowerCase();
    const ful = this.fulfillmentLabel(order).toLowerCase();
    return pay !== ful;
  }

  pickupHint(order: Order) {
    const ful = order.fulfillmentStatus || 'placed';
    if (order.status === 'cancelled' || ful === 'cancelled') return '';
    if (order.fulfillment === 'delivery') {
      if (ful === 'ready' && !order.runner) return 'Ready — waiting for a campus runner to claim your delivery.';
      if (ful === 'ready' && order.runner) return 'Runner claimed — waiting for stall handoff.';
      if (ful === 'out_for_delivery') return 'Runner is on the way — enter the drop-off code they show.';
      if (ful === 'delivered' || order.status === 'collected') return '';
      if (order.status === 'paid') return 'Paid — stall is preparing your campus delivery.';
      return '';
    }
    if (ful === 'ready') return 'Ready for pickup — collect at the stall spot.';
    if (ful === 'collected' || order.status === 'collected') return '';
    if (order.status === 'paid') return 'Paid — stall is preparing. We’ll mark Ready when you can collect.';
    return '';
  }

  statusSeverity(order: Order): 'warn' | 'success' | 'info' | 'danger' | 'secondary' {
    if (order.status === 'owed') return 'warn';
    if (order.status === 'paid') return 'info';
    if (order.status === 'collected') return 'success';
    if (order.status === 'cancelled') return 'danger';
    return 'secondary';
  }

  fulfillmentLabel(order: Order) {
    const value = order.fulfillmentStatus || 'placed';
    if (value === 'placed') return 'Placed';
    if (value === 'accepted') return 'Accepted';
    if (value === 'preparing') return 'Preparing';
    if (value === 'ready') return order.fulfillment === 'delivery' ? 'Ready for runner' : 'Ready for pickup';
    if (value === 'out_for_delivery') return 'Out for delivery';
    if (value === 'delivered') return 'Delivered';
    if (value === 'collected') return 'Collected';
    if (value === 'cancelled') return 'Cancelled';
    return value;
  }

  progressSteps(order: Order) {
    const steps: string[] =
      order.fulfillment === 'delivery'
        ? ['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered']
        : ['placed', 'accepted', 'preparing', 'ready', 'collected'];
    let current = order.fulfillmentStatus || 'placed';
    if (current === 'collected' && order.fulfillment === 'delivery') current = 'delivered';
    if (current === 'cancelled' || order.status === 'cancelled') {
      return steps.map((id) => ({ id, label: this.stepLabel(id, order), state: 'idle' as const }));
    }
    const index = Math.max(0, steps.indexOf(current));
    return steps.map((id, i) => ({
      id,
      label: this.stepLabel(id, order),
      state: (i < index ? 'done' : i === index ? 'on' : 'idle') as 'done' | 'on' | 'idle',
    }));
  }

  private stepLabel(id: string, order?: Order) {
    if (id === 'placed') return 'Placed';
    if (id === 'accepted') return 'Accepted';
    if (id === 'preparing') return 'Preparing';
    if (id === 'ready') return order?.fulfillment === 'delivery' ? 'Ready' : 'Ready';
    if (id === 'out_for_delivery') return 'With runner';
    if (id === 'delivered') return 'Delivered';
    return 'Collected';
  }

  confirmDropoff(order: Order) {
    const token = this.session.token();
    if (!token) return;
    const code = String(this.dropoffCode[order.documentId] || '').replace(/\D/g, '');
    if (code.length < 4) {
      this.notify.fail('Enter the drop-off code the runner shows.');
      return;
    }
    this.busyId = order.documentId;
    this.api.confirmDropoff(token, order.documentId, code).subscribe({
      next: () => {
        this.busyId = '';
        this.dropoffCode[order.documentId] = '';
        this.notify.ok('Drop-off confirmed — thanks.');
        this.reload();
      },
      error: (err) => {
        this.busyId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not confirm drop-off.');
      },
    });
  }

  setStars(orderId: string, stars: number) {
    this.rateStars[orderId] = stars;
  }

  sendFeedback() {
    const token = this.session.token();
    const message = this.feedback.trim();
    if (!token || message.length < 8) {
      this.notify.fail('Describe the issue so Fola can log it.');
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

  pay(order: Order) {
    const token = this.session.token();
    if (!token) return;
    const email = this.resolvePayEmail(order);

    const existingUrl = orderCheckoutUrl(order);
    if (existingUrl && (orderPayRef(order) || order.buyerEmail)) {
      if (email) {
        this.email = email;
        savePayEmail(email);
      }
      this.notify.info('Opening Paystack — you’ll come back here after paying.');
      window.location.assign(existingUrl);
      return;
    }

    if (!email) {
      this.needEmail = true;
      this.expandOrder(order);
      this.notify.fail('Add your email in the row — Paystack needs it for the receipt.');
      queueMicrotask(() =>
        document.querySelector<HTMLInputElement>('.pay-email input')?.focus(),
      );
      return;
    }
    this.email = email;
    this.needEmail = false;
    savePayEmail(email);
    this.busyId = order.documentId;
    this.api.payWithPaystack(token, order.documentId, { email, callbackUrl: paidCallbackUrl() }).subscribe({
      next: (response) => {
        const url = response.meta?.checkoutUrl || orderCheckoutUrl(response.data);
        if (!url) {
          this.busyId = '';
          this.notify.fail('Paystack did not return a checkout link. Try again.');
          this.reload();
          return;
        }
        const fee = Number(response.meta?.checkoutFee || 0);
        this.notify.ok(
          fee > 0
            ? `Opening Paystack — items ₦${Number(response.meta?.itemTotal || order.amount).toLocaleString('en-NG')} + checkout fee ₦${fee.toLocaleString('en-NG')}.`
            : 'Opening Paystack — you’ll come back here after paying.',
        );
        window.location.assign(url);
      },
      error: (err) => {
        this.busyId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not start Paystack.');
      },
    });
  }

  verify(order: Order, quiet = false, done?: (ok: boolean) => void) {
    const token = this.session.token();
    if (!token) return;
    this.busyId = order.documentId;
    this.api.verifyPaystack(token, order.documentId, orderPayRef(order) || undefined).subscribe({
      next: () => {
        this.busyId = '';
        this.posthog.capture('order_payment_verified', { amount: order.amount, payment_method: 'paystack' });
        this.posthog.log('order payment verified', { payment_method: 'paystack' });
        this.notify.ok('Payment verified.');
        this.reload(() => done?.(true));
      },
      error: (err) => {
        this.busyId = '';
        this.posthog.log(
          'order payment verification failed',
          { payment_method: 'paystack', quiet, http_status: Number(err?.status) || 0 },
          'warn',
        );
        if (quiet) {
          this.notify.info('Payment not confirmed yet — tap I’ve paid — verify after Paystack finishes.');
          done?.(false);
          return;
        }
        this.notify.fail(err?.error?.error?.message || 'Verify failed.');
        done?.(false);
      },
    });
  }

  rate(order: Order) {
    const token = this.session.token();
    if (!token || !this.canRate(order)) return;
    const stars = this.rateStars[order.documentId] || 0;
    const comment = (this.rateComment[order.documentId] || '').trim();
    if (stars < 1 || stars > 5 || !comment) {
      this.notify.fail('Pick 1–5 stars and leave a short comment.');
      return;
    }
    this.busyId = order.documentId;
    this.api.rateOrder(token, { order: order.documentId, stars, comment }).subscribe({
      next: () => {
        this.busyId = '';
        this.rated.add(order.documentId);
        this.posthog.capture('order_rated', { stars, has_comment: comment.length > 0 });
        this.notify.ok('Thanks — your rating was saved.');
        delete this.rateStars[order.documentId];
        delete this.rateComment[order.documentId];
      },
      error: (err) => {
        this.busyId = '';
        const message = err?.error?.error?.message || 'Could not save rating.';
        if (/already has your rating/i.test(message)) {
          this.rated.add(order.documentId);
          this.notify.info('You already rated this order.');
          return;
        }
        this.notify.fail(message);
      },
    });
  }
}
