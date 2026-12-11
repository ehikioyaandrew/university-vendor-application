import { Injectable, inject } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { SessionService } from '../../core/session.service';
import { Category, Order, SalesBook, SalesRange, Shop } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class StallStore {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  shop: Shop | null = null;
  orders: Order[] = [];
  categories: Category[] = [];
  book: SalesBook | null = null;
  range: SalesRange = 'day';
  ready = false;
  unreadNotifications = 0;
  private readonly liveListeners = new Set<() => void>();

  get token() {
    return this.session.token();
  }

  /** Market / desk orders still in the pickup pipeline. */
  get openOrderCount() {
    return this.orders.filter((order) => {
      if (order.status === 'cancelled') return false;
      const stage = order.fulfillmentStatus || 'placed';
      return stage === 'placed' || stage === 'accepted' || stage === 'preparing' || stage === 'ready';
    }).length;
  }

  get newOrderCount() {
    return this.orders.filter((order) => {
      if (order.status === 'cancelled') return false;
      return (order.fulfillmentStatus || 'placed') === 'placed';
    }).length;
  }

  load() {
    const token = this.token;
    if (!token) return;
    this.api.myShop(token).subscribe({
      next: (response) => {
        this.shop = response.data;
        this.ready = true;
      },
      error: () => {
        this.session.clear();
        this.ready = true;
      },
    });
    this.api.categories().subscribe({
      next: (response) => (this.categories = response.data ?? []),
    });
    this.refreshLive();
  }

  setRange(range: SalesRange) {
    this.range = range;
    this.refreshLive();
  }

  onLive(listener: () => void) {
    this.liveListeners.add(listener);
    return () => this.liveListeners.delete(listener);
  }

  refreshLive() {
    const token = this.token;
    if (!token) return;
    this.api.myShop(token, true).subscribe({
      next: (response) => {
        if (response.data) this.shop = response.data;
      },
    });
    this.api.orders(token, true).subscribe({
      next: (response) => (this.orders = response.data ?? []),
    });
    this.api.summary(token, this.range, true).subscribe({
      next: (response) => (this.book = response.data),
    });
    this.refreshNotifications(true);
    for (const listener of this.liveListeners) listener();
  }

  refreshNotifications(quiet = false) {
    const token = this.token;
    if (!token) return;
    this.api.myNotifications(token, quiet).subscribe({
      next: (response) => {
        const rows = response.data ?? [];
        this.unreadNotifications =
          response.meta?.unread ?? rows.filter((row) => !row.readAt).length;
      },
      error: () => {
        if (!quiet) this.unreadNotifications = 0;
      },
    });
  }

  markNotificationsRead(id?: string) {
    const token = this.token;
    if (!token) return;
    this.api.markNotificationsRead(token, id).subscribe({
      next: () => this.refreshNotifications(true),
    });
  }
}
