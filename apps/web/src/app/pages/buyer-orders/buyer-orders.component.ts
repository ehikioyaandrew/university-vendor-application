import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { SelectModule } from 'primeng/select';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ApiService } from '../../core/api.service';
import { assetUrl } from '../../core/media';
import { NotifyService } from '../../core/notify.service';
import { Order, OrderItem, Product } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

type VendorOption = { label: string; value: string };
type PendingSquadPay = {
  orderId: string;
  checkoutUrl: string;
  transactionRef?: string;
  checkoutFee?: number;
  chargeTotal?: number;
};

const PENDING_SQUAD_KEY = 'oja.pendingSquad';

@Component({
  selector: 'app-buyer-orders',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    FormsModule,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    DatePickerModule,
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
  rated = new Set<string>();
  feedback = '';
  feedbackBusy = false;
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

  /** Squad rejects synthetic @oja.local accounts — need a real inbox. */
  private isRealEmail(value: string) {
    const email = value.trim().toLowerCase();
    return email.includes('@') && !email.endsWith('@oja.local');
  }

  private rememberedEmail() {
    const saved = localStorage.getItem('oja.squadEmail') || '';
    if (this.isRealEmail(saved)) return saved.trim();
    const account = this.session.user()?.email || '';
    if (this.isRealEmail(account)) return account.trim();
    return '';
  }

  private resolvePayEmail(order: Order) {
    const candidates = [
      this.email,
      order.buyerEmail || '',
      localStorage.getItem('oja.squadEmail') || '',
      this.session.user()?.email || '',
    ];
    return candidates.map((v) => String(v || '').trim()).find((v) => this.isRealEmail(v)) || '';
  }

  onEmailChange(value: string) {
    this.email = value;
    this.needEmail = false;
    if (this.isRealEmail(value)) localStorage.setItem('oja.squadEmail', value.trim());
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
          this.notify.ok(`${stall} marked ${code} Ready — go collect.`);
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

  private readPendingSquad(): PendingSquadPay[] {
    try {
      const raw = sessionStorage.getItem(PENDING_SQUAD_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as PendingSquadPay[];
      return Array.isArray(parsed) ? parsed.filter((p) => p?.orderId && p?.checkoutUrl) : [];
    } catch {
      return [];
    }
  }

  private writePendingSquad(rows: PendingSquadPay[]) {
    if (!rows.length) {
      sessionStorage.removeItem(PENDING_SQUAD_KEY);
      return;
    }
    sessionStorage.setItem(PENDING_SQUAD_KEY, JSON.stringify(rows));
  }

  /** After one stall is paid, continue Squad for the next stall from the same cart checkout. */
  private continuePendingSquad(justPaidId?: string) {
    const pending = this.readPendingSquad().filter((p) => p.orderId !== justPaidId);
    const next = pending.find((p) => {
      const order = this.orders.find((o) => o.documentId === p.orderId);
      return !order || order.status === 'owed';
    });
    const rest = pending.filter((p) => p.orderId !== next?.orderId);
    this.writePendingSquad(next ? [next, ...rest] : rest);
    if (!next?.checkoutUrl) return;
    this.notify.info('Next stall payment — finishing Squad for the other shop.');
    window.setTimeout(() => {
      window.location.assign(next.checkoutUrl);
    }, 600);
  }

  private afterOrdersLoad() {
    if (!this.email) {
      const fromOrder = this.orders.map((o) => o.buyerEmail || '').find((v) => this.isRealEmail(v));
      if (fromOrder) {
        this.email = fromOrder;
        localStorage.setItem('oja.squadEmail', fromOrder);
      }
    }

    const params = this.route.snapshot.queryParamMap;
    const paidId = params.get('paid') || '';
    const ref = params.get('transaction_ref') || params.get('reference') || '';
    const target =
      (paidId
        ? this.orders.find((o) => o.documentId === paidId && o.status === 'owed')
        : undefined) ||
      (ref ? this.orders.find((o) => o.squadRef === ref && o.status === 'owed') : undefined);

    if (paidId) {
      this.focusPayId = paidId;
      this.expandedRows = { ...this.expandedRows, [paidId]: true };
    }

    if (target?.squadRef && !this.verifyingReturn) {
      this.verifyingReturn = true;
      this.verify(target, true, (ok) => {
        this.verifyingReturn = false;
        if (ok) this.continuePendingSquad(target.documentId);
      });
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {},
        replaceUrl: true,
      });
      return;
    }

    // Already paid via webhook before this page loaded — still chain next stall.
    if (paidId) {
      const paid = this.orders.find((o) => o.documentId === paidId);
      if (paid && paid.status !== 'owed') {
        this.continuePendingSquad(paidId);
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {},
          replaceUrl: true,
        });
        return;
      }
    }

    // Drop finished / unknown pending Squad rows so we don't loop forever.
    const stillDue = this.readPendingSquad().filter((p) => {
      const order = this.orders.find((o) => o.documentId === p.orderId);
      return order?.status === 'owed';
    });
    this.writePendingSquad(stillDue);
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
    return assetUrl(line.product?.image);
  }

  productThumb(order: Order) {
    const ids = [
      ...(order.items || []).map((line) => line.product?.documentId),
      order.product?.documentId,
    ].filter(Boolean) as string[];
    for (const id of ids) {
      if (this.thumbCache.has(id)) return this.thumbCache.get(id)!;
    }
    const fromLines = order.items?.map((line) => assetUrl(line.product?.image)).find(Boolean);
    return fromLines || assetUrl(order.product?.image);
  }

  /** Staging history often omits product.image — pull thumbs from product endpoint. */
  private hydrateThumbs(orders: Order[]) {
    const missing = new Set<string>();
    for (const order of orders) {
      const consider = (product?: Product | null) => {
        if (!product?.documentId) return;
        if (assetUrl(product.image) || this.thumbCache.has(product.documentId)) return;
        missing.add(product.documentId);
      };
      consider(order.product);
      for (const line of order.items || []) consider(line.product);
    }
    if (!missing.size) return;
    forkJoin(
      [...missing].map((id) =>
        this.api.product(id).pipe(
          map((res) => ({ id, url: assetUrl(res.data?.image) })),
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

  payAmountLabel(order: Order) {
    const total = Number(order.amount || 0) + this.buyerFee(order);
    return `Pay ₦${total.toLocaleString('en-NG')} with Squad`;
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

  clearFilters() {
    this.dateFrom = null;
    this.dateTo = null;
    this.vendorId = '';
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
    if (value === 'ready') return 'Ready for pickup';
    if (value === 'collected') return 'Collected';
    if (value === 'cancelled') return 'Cancelled';
    return value;
  }

  progressSteps(order: Order) {
    const steps = ['placed', 'accepted', 'preparing', 'ready', 'collected'] as const;
    const current = order.fulfillmentStatus || 'placed';
    if (current === 'cancelled' || order.status === 'cancelled') {
      return steps.map((id) => ({ id, label: this.stepLabel(id), state: 'idle' as const }));
    }
    const index = Math.max(0, steps.indexOf(current as (typeof steps)[number]));
    return steps.map((id, i) => ({
      id,
      label: this.stepLabel(id),
      state: (i < index ? 'done' : i === index ? 'on' : 'idle') as 'done' | 'on' | 'idle',
    }));
  }

  private stepLabel(id: string) {
    if (id === 'placed') return 'Placed';
    if (id === 'accepted') return 'Accepted';
    if (id === 'preparing') return 'Preparing';
    if (id === 'ready') return 'Ready';
    return 'Collected';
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

    const existingUrl = order.squadCheckoutUrl;
    if (existingUrl && (order.squadRef || order.buyerEmail)) {
      if (email) {
        this.email = email;
        localStorage.setItem('oja.squadEmail', email);
      }
      window.open(existingUrl, '_blank', 'noopener');
      this.notify.info('Squad reopened — after paying, tap I’ve paid — verify.');
      return;
    }

    if (!email) {
      this.needEmail = true;
      this.expandOrder(order);
      this.notify.fail('Add your email in the row — Squad needs it for the receipt.');
      queueMicrotask(() =>
        document.querySelector<HTMLInputElement>('.pay-email input')?.focus(),
      );
      return;
    }
    this.email = email;
    this.needEmail = false;
    localStorage.setItem('oja.squadEmail', email);
    this.busyId = order.documentId;
    const callbackUrl = `${window.location.origin}/orders?paid=${order.documentId}`;
    this.api.payWithSquad(token, order.documentId, { email, callbackUrl }).subscribe({
      next: (response) => {
        this.busyId = '';
        const fee = Number(response.meta?.checkoutFee || 0);
        this.notify.ok(
          fee > 0
            ? `Squad opened — items ₦${Number(response.meta?.itemTotal || order.amount).toLocaleString('en-NG')} + checkout fee ₦${fee.toLocaleString('en-NG')}.`
            : 'Squad checkout opened.',
        );
        const url = response.meta?.checkoutUrl || response.data.squadCheckoutUrl;
        if (url) window.open(url, '_blank', 'noopener');
        this.reload();
      },
      error: (err) => {
        this.busyId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not start Squad.');
      },
    });
  }

  verify(order: Order, quiet = false, done?: (ok: boolean) => void) {
    const token = this.session.token();
    if (!token) return;
    this.busyId = order.documentId;
    this.api.verifySquad(token, order.documentId, order.squadRef || undefined).subscribe({
      next: () => {
        this.busyId = '';
        this.notify.ok('Payment verified.');
        this.reload(() => done?.(true));
      },
      error: (err) => {
        this.busyId = '';
        if (quiet) {
          this.notify.info('Payment not confirmed yet — tap I’ve paid — verify after Squad finishes.');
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
