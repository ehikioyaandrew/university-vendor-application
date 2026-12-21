import { DatePipe, DecimalPipe, LowerCasePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Cart, Order, Product } from '../../core/models';
import { assetUrl, productPhoto } from '../../core/media';
import { SessionService } from '../../core/session.service';
import { avatarInitials, avatarPaint } from '../../shell/avatar/avatar.component';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { AlertsCardComponent } from '../../ui/alerts-card/alerts-card.component';

@Component({
  selector: 'app-account',
  imports: [HeaderComponent, SiteFooterComponent, AlertsCardComponent, RouterLink, DecimalPipe, DatePipe, LowerCasePipe],
  templateUrl: './account.component.html',
  styleUrl: './account.component.scss',
})
export class AccountComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);

  cart: Cart = { items: [], subtotal: 0, count: 0 };
  orders: Order[] = [];
  loading = true;
  avatarBroken = false;
  private thumbCache = new Map<string, string>();

  get name() {
    const user = this.session.user();
    return user?.displayName || user?.username || 'Student';
  }

  get phone() {
    return this.session.user()?.phone || '';
  }

  get campus() {
    return this.session.user()?.university?.name || '';
  }

  get avatarUrl() {
    return assetUrl(this.session.user()?.avatar);
  }

  get showAvatar() {
    return !!this.avatarUrl && !this.avatarBroken;
  }

  get initials() {
    return avatarInitials(this.name);
  }

  get paint() {
    return avatarPaint(this.name);
  }

  get openOrders() {
    return this.orders.filter(
      (o) => o.status === 'owed' || o.status === 'paid' || o.fulfillmentStatus === 'ready',
    ).length;
  }

  get recentOrders() {
    return this.orders.slice(0, 5);
  }

  constructor() {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in as a student to open your desk.');
      void this.router.navigate(['/buy'], { queryParams: { next: '/account' } });
      return;
    }
    if (!this.session.isBuyer() && this.session.isSeller()) {
      void this.router.navigateByUrl('/dashboard');
      return;
    }
    if (this.session.needsProfile()) {
      void this.router.navigate(['/onboarding'], { queryParams: { next: '/account' } });
      return;
    }

    this.api.buyerMe(token).subscribe({
      next: (response) => {
        this.session.save(token, response.data);
        this.avatarBroken = false;
      },
      error: () => undefined,
    });

    this.api.cart(token).subscribe({
      next: (response) => (this.cart = response.data),
      error: () => undefined,
    });
    this.api.orderHistory(token).subscribe({
      next: (response) => {
        this.orders = response.data ?? [];
        this.loading = false;
        this.hydrateThumbs(this.orders);
      },
      error: (err) => {
        this.loading = false;
        this.notify.fail(err?.error?.error?.message || 'Could not load your desk.');
      },
    });
  }

  statusLabel(order: Order) {
    if (order.status === 'owed') return 'Awaiting payment';
    if (order.status === 'cancelled') return 'Cancelled';
    if (order.status === 'paid' || order.status === 'collected') return 'Paid';
    return order.status;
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

  showFulfillmentChip(order: Order) {
    const pay = this.statusLabel(order).toLowerCase();
    const ful = this.fulfillmentLabel(order).toLowerCase();
    return pay !== ful;
  }

  orderRowState(order: Order) {
    if (order.status === 'owed') return 'owed';
    if (order.status === 'cancelled') return 'cancelled';
    if (order.fulfillmentStatus === 'ready') return 'ready';
    if (order.status === 'collected' || order.fulfillmentStatus === 'collected') return 'collected';
    return 'paid';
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

  private hydrateThumbs(orders: Order[]) {
    for (const order of orders) {
      const consider = (product?: Product | null) => {
        if (!product?.documentId) return;
        const url = productPhoto(product);
        if (url) this.thumbCache.set(product.documentId, url);
      };
      consider(order.product);
      for (const line of order.items || []) consider(line.product);
    }
  }

}
