import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ToolbarModule } from 'primeng/toolbar';
import { interval } from 'rxjs';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { SalesRange, paidOnline } from '../../../core/models';
import { SessionService } from '../../../core/session.service';
import { shopIsOpen } from '../../../core/shop-open';
import { PhotoComponent } from '../../../shell/photo/photo.component';
import { FieldComponent } from '../../../ui/field/field.component';
import { CountdownComponent } from '../../../ui/countdown/countdown.component';
import { PersonRowComponent } from '../../../ui/person-row/person-row.component';
import { downloadExcel, downloadPdf } from '../export-book';
import { StallStore } from '../stall.store';

@Component({
  selector: 'app-dash-home',
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
    PhotoComponent,
    FieldComponent,
    CountdownComponent,
    PersonRowComponent,
    ButtonModule,
    InputTextModule,
    InputNumberModule,
    SelectModule,
    MessageModule,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class DashHomeComponent {
  readonly stall = inject(StallStore);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly session = inject(SessionService);
  readonly ranges: { id: SalesRange; label: string }[] = [
    { id: 'day', label: 'Today' },
    { id: 'week', label: 'This week' },
    { id: 'month', label: 'This month' },
  ];
  readonly pays = [
    { id: 'cash' as const, label: 'Cash now' },
    { id: 'transfer' as const, label: 'Bank transfer' },
    { id: 'owe' as const, label: 'Owes me' },
  ];
  buyerName = '';
  productId = '';
  quantity = 1;
  amount = 0;
  pay: 'cash' | 'transfer' | 'owe' = 'cash';
  receipt: File | null = null;

  get opening() {
    return !!this.stall.shop && !shopIsOpen(this.stall.shop);
  }
  linkCopied = false;
  busy = false;
  bump = false;
  now = Date.now();
  private made = -1;

  constructor() {
    const destroyRef = inject(DestroyRef);
    interval(1000)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        this.now = Date.now();
        const made = this.stall.book?.made ?? -1;
        if (this.made >= 0 && made !== this.made) {
          this.bump = true;
          setTimeout(() => (this.bump = false), 500);
        }
        this.made = made;
      });
  }

  get chosen() {
    return this.stall.shop?.products?.find((item) => item.documentId === this.productId);
  }

  get itemOptions() {
    return [
      { label: 'Custom amount', value: '' },
      ...(this.stall.shop?.products ?? []).map((item) => ({
        label: `${item.name} · ₦${item.price.toLocaleString('en-NG')}`,
        value: item.documentId,
      })),
    ];
  }

  get quote() {
    const qty = Math.max(1, Number(this.quantity) || 1);
    if (this.chosen) return this.chosen.price * qty;
    return Math.max(0, Number(this.amount) || 0);
  }

  get transferTotal() {
    return Number(this.stall.book?.transfer ?? 0);
  }

  get onlineTotal() {
    return Number(this.stall.book?.online ?? 0);
  }

  get onlineFeeTotal() {
    return Number(this.stall.book?.onlineFee ?? 0);
  }

  get onlineNetTotal() {
    return Number(this.stall.book?.onlineNet ?? Math.max(0, this.onlineTotal - this.onlineFeeTotal));
  }

  get ojaFeePercent() {
    return Number(this.stall.book?.ojaFeePercent ?? 2.5);
  }

  get digitalTotal() {
    return this.transferTotal + this.onlineTotal;
  }

  saleDetail(sale: {
    quantity: number;
    item: string;
    amount: number;
    paymentMethod: string | null;
    platformFee?: number;
    sellerNet?: number;
    feePaidBy?: 'seller' | 'buyer' | null;
  }) {
    const base = `${sale.quantity} × ${sale.item} · ₦${Number(sale.amount).toLocaleString('en-NG')}`;
    if (!paidOnline(sale.paymentMethod)) return base;
    const net = Number(sale.sellerNet ?? sale.amount);
    if (sale.feePaidBy === 'buyer') {
      return `${base} · you keep ₦${net.toLocaleString('en-NG')} (buyer paid checkout fee)`;
    }
    const fee = Number(sale.platformFee || 0);
    if (fee <= 0) return `${base} · you get ~₦${net.toLocaleString('en-NG')}`;
    return `${base} · Oja ${this.ojaFeePercent}% ₦${fee.toLocaleString('en-NG')} · you get ~₦${net.toLocaleString('en-NG')}`;
  }

  get preview() {
    const figure = `₦${this.quote.toLocaleString('en-NG')}`;
    if (this.pay === 'owe') return `${figure} stays on Still owing until they pay.`;
    if (this.pay === 'transfer') return `${figure} recorded as bank transfer on Made now.`;
    return `${figure} recorded as cash on Made now.`;
  }

  get suspended() {
    return this.stall.shop?.status === 'suspended';
  }

  get pendingApproval() {
    return this.stall.shop?.status === 'pending';
  }

  get subscriptionAlert(): { severity: 'warn' | 'error'; text: string; link?: string } | null {
    const shop = this.stall.shop;
    if (!shop) return null;
    const status = shop.subscriptionStatus;
    if (status === 'expired') {
      return {
        severity: 'error',
        text: 'Stall plan unpaid or expired — pay in Settings so your items can stay on the market.',
        link: '/dashboard/plan?sub=pay',
      };
    }
    if (status === 'grace') {
      return {
        severity: 'warn',
        text: 'Subscription in grace — renew in Settings so the stall stays visible.',
        link: '/dashboard/plan?sub=pay',
      };
    }
    if (shop.subscriptionEndsAt && status === 'active') {
      const ends = new Date(shop.subscriptionEndsAt).getTime();
      const days = (ends - Date.now()) / 86_400_000;
      if (days >= 0 && days <= 7) {
        return {
          severity: 'warn',
          text: `Subscription ends ${new Date(shop.subscriptionEndsAt).toLocaleDateString('en-NG')} — ${Math.ceil(days)} day(s) left.`,
          link: '/dashboard/plan?sub=pay',
        };
      }
    }
    return null;
  }

  get settlementAlert(): { severity: 'warn' | 'info'; text: string; link?: string } | null {
    const shop = this.stall.shop;
    if (!shop || this.suspended) return null;
    if (!shop.accountNumber || !shop.bankCode) {
      return {
        severity: 'warn',
        text: 'Add a settlement bank account so Paystack sales can be paid out into your account.',
        link: '/dashboard/settings',
      };
    }
    return null;
  }

  get stallNameAlert(): { severity: 'warn'; text: string; link: string } | null {
    const shop = this.stall.shop;
    if (!shop || this.suspended) return null;
    if (String(shop.name || '').trim().length >= 2) return null;
    return {
      severity: 'warn',
      text: 'Your stall has no store name. Buyers and mail need a clear name — update it in Settings.',
      link: '/dashboard/settings',
    };
  }

  get contactEmailAlert(): { severity: 'warn'; text: string; link: string } | null {
    if (!this.session.needsSellerContactEmail()) return null;
    return {
      severity: 'warn',
      text: 'Add a real contact email so Oja can send paid-order and password-reset mail to this stall.',
      link: '/dashboard/settings',
    };
  }

  get publicUrl() {
    const id = this.stall.shop?.documentId;
    if (!id || typeof window === 'undefined') return '';
    return `${window.location.origin}/shops/${id}`;
  }

  async copyPublicLink() {
    const url = this.publicUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.linkCopied = true;
      this.notify.ok('Public stall link copied.');
      setTimeout(() => (this.linkCopied = false), 2000);
    } catch {
      this.notify.fail('Could not copy link. Copy it from the address bar on your public page.');
    }
  }

  pickReceipt(event: Event) {
    const input = event.target as HTMLInputElement;
    this.receipt = input.files?.[0] ?? null;
  }

  get fresh() {
    if (!this.stall.book) return 'Live';
    const seconds = Math.max(0, Math.round((this.now - Date.parse(this.stall.book.asOf)) / 1000));
    if (seconds < 8) return 'Live · just updated';
    return `Live · updated ${seconds}s ago`;
  }

  paySeverity(method: 'cash' | 'transfer' | 'paystack' | 'squad' | null, status: string): 'success' | 'info' | 'warn' | 'secondary' {
    if (method === 'cash') return 'success';
    if (method === 'transfer') return 'info';
    if (paidOnline(method)) return 'info';
    if (status === 'owed') return 'warn';
    return 'secondary';
  }

  payLabel(method: 'cash' | 'transfer' | 'paystack' | 'squad' | null, status: string) {
    if (method === 'cash') return 'Cash';
    if (method === 'transfer') return 'Transfer';
    if (paidOnline(method)) return 'Paystack';
    if (status === 'owed') return 'Owes';
    return status;
  }

  excel() {
    if (this.stall.shop && this.stall.book) downloadExcel(this.stall.shop.name, this.stall.book);
  }

  pdf() {
    if (this.stall.shop && this.stall.book) downloadPdf(this.stall.shop.name, this.stall.book);
  }

  save() {
    const token = this.stall.token;
    if (!token || this.opening || this.suspended || this.pendingApproval) return;
    this.busy = true;
    const paymentMethod = this.pay === 'cash' || this.pay === 'transfer' ? this.pay : undefined;
    const finish = (receiptId?: number) => {
      this.api
        .recordSale(token, {
          buyerName: this.buyerName,
          quantity: Math.max(1, Number(this.quantity) || 1),
          ...(this.productId ? { product: this.productId } : { amount: Math.max(0, Number(this.amount) || 0) }),
          ...(paymentMethod ? { paymentMethod } : {}),
          ...(receiptId ? { receipt: receiptId } : {}),
        })
        .subscribe({
          next: () => {
            this.buyerName = '';
            this.productId = '';
            this.quantity = 1;
            this.amount = 0;
            this.pay = 'cash';
            this.receipt = null;
            this.busy = false;
            if (paymentMethod === 'transfer') {
              this.notify.ok('Bank transfer saved to the book.');
            } else if (receiptId) {
              this.notify.ok('Sale and receipt saved.');
            }
            this.stall.refreshLive();
          },
          error: (err) => {
            this.busy = false;
            this.notify.fail(err?.error?.error?.message || 'That sale was not saved.');
          },
        });
    };

    if (!this.receipt) {
      finish();
      return;
    }
    this.api.uploadShopMedia(token, this.receipt).subscribe({
      next: (files) => {
        if (!files[0]?.id) {
          this.busy = false;
          this.notify.fail('Receipt photo was not uploaded.');
          return;
        }
        finish(files[0].id);
      },
      error: () => {
        this.busy = false;
        this.notify.fail('Receipt photo was not uploaded.');
      },
    });
  }
}
