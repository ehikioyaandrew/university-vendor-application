import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { StallWallet } from '../../../core/models';
import { PosthogService } from '../../../core/posthog.service';
import { StallStore } from '../stall.store';

@Component({
  selector: 'app-dash-wallet',
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    TagModule,
  ],
  templateUrl: './wallet.component.html',
  styleUrl: './wallet.component.scss',
})
export class DashWalletComponent {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  readonly stall = inject(StallStore);
  private readonly posthog = inject(PosthogService);

  wallet: StallWallet | null = null;
  amount: number | null = null;
  note = '';
  busy = false;
  error = '';

  constructor() {
    this.reload();
  }

  reload() {
    const token = this.stall.token;
    if (!token) return;
    this.api.stallWallet(token).subscribe({
      next: (response) => {
        this.wallet = response.data;
        if (this.amount == null && response.data.available > 0) {
          this.amount = response.data.available;
        }
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load wallet.'),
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

  withdraw() {
    const token = this.stall.token;
    const amount = Math.round(Number(this.amount) || 0);
    if (!token || !this.wallet) return;
    if (!this.wallet.bankReady) {
      this.notify.fail('Add bank details in Settings first.');
      return;
    }
    this.busy = true;
    this.api.requestWalletWithdraw(token, { amount, note: this.note.trim() || undefined }).subscribe({
      next: (response) => {
        this.busy = false;
        this.wallet = response.data;
        this.note = '';
        this.posthog.capture('payout_requested', { amount });
        this.notify.ok('Payout requested — Oja will send to your bank and mark it paid.');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not request payout.');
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
