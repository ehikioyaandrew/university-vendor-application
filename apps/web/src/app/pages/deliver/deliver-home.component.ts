import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Order, RunnerWallet } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-deliver-home',
  imports: [HeaderComponent, SiteFooterComponent, RouterLink, DecimalPipe, FormsModule],
  templateUrl: './deliver-home.component.html',
  styleUrl: './deliver-home.component.scss',
})
export class DeliverHomeComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly realtime = inject(RealtimeService);

  jobs: Order[] = [];
  mine: Order[] = [];
  wallet: RunnerWallet | null = null;
  loading = true;
  busyId = '';
  online = true;
  withdrawBusy = false;
  bankName = '';
  accountName = '';
  accountNumber = '';

  get campus() {
    return this.session.user()?.university?.name || 'Your campus';
  }

  get activeRun() {
    return this.mine.find(
      (o) =>
        o.fulfillmentStatus === 'ready' ||
        o.fulfillmentStatus === 'out_for_delivery' ||
        (o.runner && o.status !== 'collected' && o.fulfillmentStatus !== 'delivered' && o.fulfillmentStatus !== 'cancelled'),
    );
  }

  get todayFees() {
    return this.mine
      .filter((o) => o.fulfillmentStatus === 'delivered' || o.status === 'collected')
      .reduce((sum, o) => sum + Math.max(0, Number(o.deliveryFee || 0)), 0);
  }

  get todayDrops() {
    return this.mine.filter((o) => o.fulfillmentStatus === 'delivered' || o.status === 'collected').length;
  }

  get heldFee() {
    const run = this.activeRun;
    if (!run || run.fulfillmentStatus === 'delivered') return 0;
    return Math.max(0, Number(run.deliveryFee || 0));
  }

  constructor() {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in as a student to open the runner desk.');
      void this.router.navigate(['/buy'], { queryParams: { next: '/deliver' } });
      return;
    }
    if (!this.session.user()?.university?.documentId) {
      this.notify.info('Pick your campus first — runs stay on one university.');
      void this.router.navigateByUrl('/onboarding');
      return;
    }
    this.reload();
    this.realtime.connect();
    const off = this.realtime.onOrderPulse(() => this.reload(true));
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  reload(quiet = false) {
    const token = this.session.token();
    if (!token) return;
    if (!quiet) this.loading = true;
    this.api.deliveryJobs(token).subscribe({
      next: (res) => {
        this.jobs = res.data || [];
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        if (!quiet) this.notify.fail(err?.error?.error?.message || 'Could not load open runs.');
      },
    });
    this.api.deliveryMine(token).subscribe({
      next: (res) => {
        this.mine = res.data || [];
      },
      error: () => undefined,
    });
    this.api.deliveryWallet(token).subscribe({
      next: (res) => {
        this.wallet = res.data;
      },
      error: () => undefined,
    });
  }

  claim(order: Order) {
    const token = this.session.token();
    if (!token || this.busyId) return;
    this.busyId = order.documentId;
    this.api.claimDelivery(token, order.documentId).subscribe({
      next: (res) => {
        this.busyId = '';
        this.notify.ok('Run claimed — show the pickup code at the stall.');
        void this.router.navigate(['/deliver', res.data.documentId]);
      },
      error: (err) => {
        this.busyId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not claim that run.');
        this.reload(true);
      },
    });
  }

  openActive() {
    const run = this.activeRun;
    if (run) void this.router.navigate(['/deliver', run.documentId]);
  }

  fee(order: Order) {
    return Math.max(0, Number(order.deliveryFee || 400));
  }

  withdraw() {
    const token = this.session.token();
    if (!token || this.withdrawBusy) return;
    const bankName = this.bankName.trim();
    const accountName = this.accountName.trim();
    const accountNumber = this.accountNumber.replace(/\D/g, '');
    if (!bankName || !accountName || accountNumber.length < 10) {
      this.notify.fail('Add bank name, account name, and a valid account number.');
      return;
    }
    this.withdrawBusy = true;
    this.api.deliveryWithdraw(token, { bankName, accountName, accountNumber }).subscribe({
      next: (res) => {
        this.withdrawBusy = false;
        this.wallet = res.data;
        this.notify.ok('Payout requested — Oja will send it to your bank.');
      },
      error: (err) => {
        this.withdrawBusy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not request payout.');
      },
    });
  }

  routeLine(order: Order) {
    const stall = order.shop?.name || 'Stall';
    const drop = order.address?.label || order.address?.line || 'Buyer drop';
    return `${stall} → ${drop}`;
  }
}
