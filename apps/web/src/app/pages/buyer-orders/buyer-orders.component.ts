import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Order } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { FieldComponent } from '../../ui/field/field.component';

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
    InputTextModule,
    TextareaModule,
    TagModule,
    FieldComponent,
  ],
  templateUrl: './buyer-orders.component.html'
})
export class BuyerOrdersComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);
  orders: Order[] = [];
  email = '';
  busyId = '';
  rateStars: Record<string, number> = {};
  rateComment: Record<string, string> = {};
  rated = new Set<string>();
  feedback = '';
  feedbackBusy = false;

  constructor() {
    this.reload();
    if (!this.session.token()) return;
    this.realtime.connect();
    const off = this.realtime.onOrderPulse(() => this.reload());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  reload() {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in as a student to see your orders.');
      void this.router.navigate(['/buy'], { queryParams: { next: '/orders' } });
      return;
    }
    this.api.orderHistory(token).subscribe({
      next: (response) => (this.orders = response.data ?? []),
      error: (err) => {
        const msg = err?.error?.error?.message || 'Could not load orders.';
        this.notify.fail(
          /forbidden/i.test(String(msg))
            ? 'Sign in as a buyer to see My orders (seller Dash login cannot load this list yet).'
            : msg,
        );
      },
    });
  }

  canRate(order: Order) {
    return order.status === 'collected' && !this.rated.has(order.documentId);
  }

  statusLabel(order: Order) {
    if (order.status === 'owed') return 'Awaiting payment';
    if (order.status === 'paid') return 'Paid';
    if (order.status === 'collected') return 'Collected';
    if (order.status === 'cancelled') return 'Cancelled';
    return order.status;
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
    const email = this.email.trim() || order.buyerEmail || '';
    if (!email.includes('@')) {
      this.notify.fail('Enter an email for Squad checkout.');
      return;
    }
    this.busyId = order.documentId;
    this.api.payWithSquad(token, order.documentId, { email }).subscribe({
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

  verify(order: Order) {
    const token = this.session.token();
    if (!token) return;
    this.busyId = order.documentId;
    this.api.verifySquad(token, order.documentId, order.squadRef || undefined).subscribe({
      next: () => {
        this.busyId = '';
        this.notify.ok('Payment verified.');
        this.reload();
      },
      error: (err) => {
        this.busyId = '';
        this.notify.fail(err?.error?.error?.message || 'Verify failed.');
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
