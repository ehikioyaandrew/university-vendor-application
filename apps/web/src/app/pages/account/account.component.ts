import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Cart, Order } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-account',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    TagModule,
  ],
  templateUrl: './account.component.html',
})
export class AccountComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);

  cart: Cart = { items: [], subtotal: 0, count: 0 };
  orders: Order[] = [];
  loading = true;

  get name() {
    const user = this.session.user();
    return user?.displayName || user?.username || 'Student';
  }

  get phone() {
    return this.session.user()?.phone || this.session.user()?.username || '';
  }

  get openOrders() {
    return this.orders.filter(
      (o) => o.status === 'owed' || o.status === 'paid' || o.fulfillmentStatus === 'ready',
    ).length;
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
    this.api.cart(token).subscribe({
      next: (response) => (this.cart = response.data),
      error: () => undefined,
    });
    this.api.orderHistory(token).subscribe({
      next: (response) => {
        this.orders = response.data ?? [];
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.notify.fail(err?.error?.error?.message || 'Could not load your desk.');
      },
    });
  }

  statusSeverity(status: string | undefined) {
    switch (status) {
      case 'paid':
      case 'ready':
        return 'success' as const;
      case 'owed':
        return 'warn' as const;
      case 'cancelled':
        return 'danger' as const;
      default:
        return 'secondary' as const;
    }
  }

  logout() {
    this.session.clear();
    void this.router.navigateByUrl('/');
  }
}
