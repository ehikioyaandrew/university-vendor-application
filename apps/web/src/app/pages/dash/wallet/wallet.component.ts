import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { StallWallet } from '../../../core/models';
import { PosthogService } from '../../../core/posthog.service';
import { StallStore } from '../stall.store';

@Component({
  selector: 'app-dash-wallet',
  imports: [FormsModule, RouterLink, DecimalPipe, DatePipe, ButtonModule, MessageModule],
  templateUrl: './wallet.component.html',
  styleUrl: './wallet.component.scss',
})
export class DashWalletComponent {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  readonly stall = inject(StallStore);
  private readonly posthog = inject(PosthogService);

  wallet: StallWallet | null = null;
  busy = false;
  error = '';

  constructor() {
    this.reload();
    const off = this.stall.onLive(() => this.reload(true));
    inject(DestroyRef).onDestroy(() => off());
  }

  reload(quiet = false) {
    const token = this.stall.token;
    if (!token) return;
    this.api.stallWallet(token, quiet).subscribe({
      next: (response) => {
        this.wallet = response.data;
      },
      error: (err) => {
        if (!quiet) this.error = err?.error?.error?.message || 'Could not load wallet.';
      },
    });
  }

  reasonLabel(reason: string) {
    switch (reason) {
      case 'paystack_sale':
      case 'squad_sale': // old rows
        return 'Paystack sale';
      case 'plan_charge':
        return 'Stall plan';
      case 'payout':
        return 'Payout';
      case 'ai_pack':
        return 'AI pack';
      default:
        return 'Adjustment';
    }
  }

  statusTone(status: string) {
    if (status === 'pending') return 'warn' as const;
    if (status === 'cancelled') return 'danger' as const;
    return 'success' as const;
  }

  setReserve(event: Event) {
    const token = this.stall.token;
    const keep = (event.target as HTMLInputElement).checked;
    if (!token) return;
    this.busy = true;
    this.api.setPlanReserve(token, keep).subscribe({
      next: (response) => {
        this.busy = false;
        this.wallet = response.data;
        this.notify.ok(keep ? 'Next plan will stay aside from the held balance.' : 'Plan reserve is off.');
      },
      error: (err) => {
        this.busy = false;
        this.reload(true);
        this.notify.fail(err?.error?.error?.message || 'Could not update the plan reserve.');
      },
    });
  }

  releaseHeld() {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.releaseHeld(token).subscribe({
      next: (response) => {
        this.busy = false;
        this.wallet = response.data;
        this.notify.ok('Release sent. Oja will mark it paid after the transfer.');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not release money waiting on bank.');
      },
    });
  }

  payPlan() {
    const token = this.stall.token;
    if (!token) return;
    this.busy = true;
    this.api.payPlanFromWallet(token).subscribe({
      next: (response) => {
        this.busy = false;
        this.wallet = response.data;
        this.stall.load();
        this.posthog.capture('stall_plan_paid_from_wallet', { amount: response.meta?.amount });
        this.notify.ok(
          `Stall plan paid from wallet${response.meta?.amount ? ` (₦${response.meta.amount})` : ''}.`,
        );
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not pay plan from wallet.');
      },
    });
  }
}
