import { DecimalPipe } from '@angular/common';
import { Component, DoCheck, OnDestroy, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { Review, StallPlanOption } from '../../../core/models';
import { PosthogService } from '../../../core/posthog.service';
import { shopIsOpen } from '../../../core/shop-open';
import { PhotoComponent } from '../../../shell/photo/photo.component';
import { FieldComponent } from '../../../ui/field/field.component';
import { StallStore } from '../stall.store';

const NIGERIAN_BANKS = [
  { name: 'Access Bank', code: '044' },
  { name: 'Ecobank', code: '050' },
  { name: 'Fidelity Bank', code: '070' },
  { name: 'First Bank', code: '011' },
  { name: 'FCMB', code: '214' },
  { name: 'GTBank', code: '058' },
  { name: 'Heritage Bank', code: '030' },
  { name: 'Jaiz Bank', code: '301' },
  { name: 'Keystone Bank', code: '082' },
  { name: 'Kuda', code: '090267' },
  { name: 'OPay', code: '100004' },
  { name: 'PalmPay', code: '100033' },
  { name: 'Polaris Bank', code: '076' },
  { name: 'Providus Bank', code: '101' },
  { name: 'Stanbic IBTC', code: '221' },
  { name: 'Sterling Bank', code: '232' },
  { name: 'UBA', code: '033' },
  { name: 'Union Bank', code: '032' },
  { name: 'Unity Bank', code: '215' },
  { name: 'Wema Bank', code: '035' },
  { name: 'Zenith Bank', code: '057' },
] as const;

type SettingsTab = 'visibility' | 'plan' | 'details' | 'photo' | 'bank' | 'reviews';
type PayMethod = 'cash' | 'paystack';

@Component({
  selector: 'app-dash-shop',
  imports: [
    FormsModule,
    DecimalPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    PhotoComponent,
    FieldComponent,
  ],
  templateUrl: './shop.component.html',
  styleUrl: './shop.component.scss',
})
export class DashShopComponent implements DoCheck, OnDestroy {
  readonly stall = inject(StallStore);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);

  readonly banks = NIGERIAN_BANKS.map((bank) => ({
    label: bank.name,
    value: bank.code,
    name: bank.name,
  }));

  readonly tabs: { id: SettingsTab; label: string }[] = [
    { id: 'visibility', label: 'Visibility' },
    { id: 'plan', label: 'Plan' },
    { id: 'details', label: 'Details' },
    { id: 'photo', label: 'Photo' },
    { id: 'bank', label: 'Bank' },
    { id: 'reviews', label: 'Reviews' },
  ];

  /** Settings page tabs — Plan lives under Money → Plan. */
  get settingsTabs() {
    return this.tabs.filter((row) => row.id !== 'plan');
  }

  readonly payMethods: { id: PayMethod; label: string }[] = [
    { id: 'cash', label: 'Cash' },
    { id: 'paystack', label: 'Paystack' },
  ];

  tab: SettingsTab = 'visibility';
  name = '';
  spot = '';
  bankCode = '';
  accountName = '';
  accountNumber = '';
  bvn = '';
  photo: File | null = null;
  previewUrl = '';
  reviews: Review[] = [];
  plans: StallPlanOption[] = [];
  payPlan: 'semester' | 'yearly' | 'monthly' = 'semester';
  payMethod: PayMethod = 'cash';
  payEmail = '';

  busyProfile = false;
  busyBank = false;
  busyKyc = false;
  busyCover = false;
  busyOpen = false;
  busySub = false;

  resetOpen = false;
  cashOpen = false;

  private seededFor = '';
  private reviewsFor = '';
  private subHandled = false;

  constructor() {
    const seededTab = this.route.snapshot.data['tab'] as SettingsTab | undefined;
    if (seededTab) this.tab = seededTab;

    this.api.stallPlans().subscribe({
      next: (response) => {
        this.plans = response.data?.plans ?? [];
        if (!this.plans.some((row) => row.id === this.payPlan)) {
          this.payPlan = this.plans[0]?.id ?? 'semester';
        }
      },
      error: () => (this.plans = []),
    });
    this.route.queryParamMap.subscribe((params) => {
      const sub = params.get('sub');
      if (!sub || this.subHandled) return;
      if (!this.planOnly) {
        void this.router.navigate(['/dashboard/plan'], { queryParams: { sub }, replaceUrl: true });
        return;
      }
      this.tab = 'plan';
      if (sub === 'paid') {
        this.subHandled = true;
        this.payMethod = 'paystack';
        this.verifySubscriptionPay();
      } else if (sub === 'pay') {
        this.notify.info('Finish your stall plan so the shelf can stay on campus.');
      }
    });
  }

  get planOnly() {
    return this.route.snapshot.data['tab'] === 'plan';
  }

  ngDoCheck() {
    const id = this.stall.shop?.documentId || '';
    if (id && id !== this.seededFor) this.seedFromShop();
    if (id && id !== this.reviewsFor) this.loadReviews();
  }

  get opening() {
    return !!this.stall.shop && !shopIsOpen(this.stall.shop);
  }

  get avgStars() {
    if (!this.reviews.length) return 0;
    return this.reviews.reduce((sum, row) => sum + Number(row.stars || 0), 0) / this.reviews.length;
  }

  ngOnDestroy() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
  }

  get bankReady() {
    const shop = this.stall.shop;
    return !!(shop?.bankName && shop?.accountNumber);
  }

  get kycVerified() {
    return this.stall.shop?.kycStatus === 'verified';
  }

  get selectedBankName() {
    return this.banks.find((bank) => bank.value === this.bankCode)?.name || '';
  }

  get needsSubscriptionPay() {
    const shop = this.stall.shop;
    if (!shop || shop.subscriptionStatus === 'waived') return false;
    if (
      shop.subscriptionPlan !== 'semester' &&
      shop.subscriptionPlan !== 'monthly' &&
      shop.subscriptionPlan !== 'yearly'
    ) {
      return false;
    }
    if (shop.subscriptionStatus === 'expired' || shop.subscriptionStatus === 'grace') return true;
    return !!(
      shop.subscriptionStatus === 'active' &&
      shop.subscriptionEndsAt &&
      new Date(shop.subscriptionEndsAt).getTime() < Date.now()
    );
  }

  get canRenewSoon() {
    const shop = this.stall.shop;
    if (!shop || shop.subscriptionStatus !== 'active' || !shop.subscriptionEndsAt) return false;
    const days = (new Date(shop.subscriptionEndsAt).getTime() - Date.now()) / 86_400_000;
    return days >= 0 && days <= 7;
  }

  get showSubscriptionPay() {
    return this.needsSubscriptionPay || this.canRenewSoon;
  }

  get selectedPayPlan() {
    return this.plans.find((row) => row.id === this.payPlan) ?? null;
  }

  get payLabel() {
    const amount = this.selectedPayPlan?.amountNaira;
    if (this.payMethod === 'cash') {
      if (amount == null) return 'Confirm cash payment';
      return `Confirm cash ₦${amount.toLocaleString('en-NG')}`;
    }
    if (amount == null) return 'Pay with Paystack';
    return `Pay ₦${amount.toLocaleString('en-NG')} with Paystack`;
  }

  get planSummary() {
    const shop = this.stall.shop;
    if (!shop) return 'No plan yet';
    if (shop.subscriptionStatus === 'waived') return 'Waived by Oja — no charge';
    const plan = shop.subscriptionPlan || '—';
    const status = shop.subscriptionStatus || '—';
    const ends = shop.subscriptionEndsAt
      ? ` · ends ${new Date(shop.subscriptionEndsAt).toLocaleDateString('en-NG')}`
      : '';
    return `${plan} · ${status}${ends}`;
  }

  seedFromShop() {
    const shop = this.stall.shop;
    if (!shop) return;
    this.name = shop.name || '';
    this.spot = shop.spot || '';
    this.bankCode = shop.bankCode || '';
    this.accountName = shop.accountName || '';
    this.accountNumber = shop.accountNumber || '';
    if (
      shop.subscriptionPlan === 'semester' ||
      shop.subscriptionPlan === 'monthly' ||
      shop.subscriptionPlan === 'yearly'
    ) {
      this.payPlan = shop.subscriptionPlan === 'monthly' ? 'semester' : shop.subscriptionPlan;
    }
    this.seededFor = shop.documentId;
  }

  loadReviews() {
    const shop = this.stall.shop;
    if (!shop) return;
    this.reviewsFor = shop.documentId;
    this.api.reviews(shop.documentId).subscribe({
      next: (response) => (this.reviews = response.data ?? []),
      error: () => (this.reviews = []),
    });
  }

  goLive() {
    const token = this.stall.token;
    if (!token) return;
    this.busyOpen = true;
    this.api.goLiveMyShop(token).subscribe({
      next: (response) => {
        this.busyOpen = false;
        this.posthog.capture('stall_went_live');
        this.notify.ok(response.meta?.detail || 'Stall is live.');
        this.seededFor = '';
        this.stall.load();
      },
      error: (err) => {
        this.busyOpen = false;
        this.notify.fail(err?.error?.error?.message || 'Could not go live.');
      },
    });
  }

  askResetSetup() {
    this.resetOpen = true;
  }

  confirmResetSetup() {
    const token = this.stall.token;
    if (!token) return;
    this.busyOpen = true;
    this.api.resetMyShopSetup(token).subscribe({
      next: (response) => {
        this.busyOpen = false;
        this.resetOpen = false;
        this.notify.ok(response.meta?.detail || 'Setup window reset.');
        this.seededFor = '';
        this.stall.load();
      },
      error: (err) => {
        this.busyOpen = false;
        this.notify.fail(err?.error?.error?.message || 'Could not reset setup.');
      },
    });
  }

  pick(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.photo = file;
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = file ? URL.createObjectURL(file) : '';
  }

  saveProfile() {
    const token = this.stall.token;
    const shop = this.stall.shop;
    if (!token || !shop) return;
    const name = this.name.trim();
    const spot = this.spot.trim();
    if (!name || !spot) {
      this.notify.fail('Stall name and spot are required.');
      return;
    }
    this.busyProfile = true;
    this.api.updateShop(token, shop.documentId, { name, spot }).subscribe({
      next: () => {
        this.busyProfile = false;
        this.notify.ok('Stall details saved.');
        this.seededFor = '';
        this.stall.load();
      },
      error: (err) => {
        this.busyProfile = false;
        this.notify.fail(err?.error?.error?.message || 'Could not save stall details.');
      },
    });
  }

  saveCover() {
    const token = this.stall.token;
    const shop = this.stall.shop;
    if (!token || !shop) return;
    if (!this.photo) {
      this.notify.fail('Choose a shop photo first.');
      return;
    }
    this.busyCover = true;
    this.api.uploadShopMedia(token, this.photo).subscribe({
      next: (files) => {
        const id = files[0]?.id;
        if (!id) {
          this.busyCover = false;
          this.notify.fail('That shop photo was not saved.');
          return;
        }
        this.api.updateShopCover(token, shop.documentId, id).subscribe({
          next: () => {
            this.photo = null;
            if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
            this.previewUrl = '';
            this.busyCover = false;
            this.notify.ok('Shop photo updated.');
            this.seededFor = '';
            this.stall.load();
          },
          error: () => {
            this.busyCover = false;
            this.notify.fail('That shop photo was not saved.');
          },
        });
      },
      error: () => {
        this.busyCover = false;
        this.notify.fail('That shop photo was not saved.');
      },
    });
  }

  saveBank() {
    const token = this.stall.token;
    const shop = this.stall.shop;
    if (!token || !shop) return;
    const bankName = this.selectedBankName;
    const bankCode = this.bankCode.trim();
    const accountName = this.accountName.trim();
    const accountNumber = this.accountNumber.replace(/\s+/g, '').trim();
    if (!bankName || !bankCode || !accountName || !accountNumber) {
      this.notify.fail('Bank, account name, and account number are required for settlement.');
      return;
    }
    if (!/^\d{10}$/.test(accountNumber)) {
      this.notify.fail('Enter a 10-digit Nigerian account number.');
      return;
    }
    this.busyBank = true;
    this.api
      .updateShop(token, shop.documentId, { bankName, bankCode, accountName, accountNumber })
      .subscribe({
        next: () => {
          this.busyBank = false;
          this.bvn = '';
          this.notify.ok('Settlement account saved. Verify BVN to unlock Paystack settlement.');
          this.seededFor = '';
          this.stall.load();
        },
        error: (err) => {
          this.busyBank = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save settlement account.');
        },
      });
  }

  verifyKyc() {
    const token = this.stall.token;
    if (!token) return;
    const bvn = this.bvn.replace(/\D/g, '');
    if (!/^\d{11}$/.test(bvn)) {
      this.notify.fail('Enter your 11-digit BVN.');
      return;
    }
    this.busyKyc = true;
    this.api.verifyShopKyc(token, bvn).subscribe({
      next: (res) => {
        this.busyKyc = false;
        this.bvn = '';
        this.notify.ok(
          res.meta?.alreadyVerified ? 'KYC already verified.' : 'KYC verified. Settlement can settle to your bank.',
        );
        this.seededFor = '';
        this.stall.load();
      },
      error: (err) => {
        this.busyKyc = false;
        this.notify.fail(err?.error?.error?.message || 'Could not verify KYC.');
        this.seededFor = '';
        this.stall.load();
      },
    });
  }

  startPay() {
    if (this.payMethod === 'cash') {
      this.cashOpen = true;
      return;
    }
    this.paySubscription();
  }

  confirmCashPay() {
    this.cashOpen = false;
    this.paySubscription();
  }

  paySubscription() {
    const token = this.stall.token;
    if (!token || !this.stall.shop) return;

    if (this.payMethod === 'paystack') {
      const email = this.payEmail.trim();
      if (!email) {
        this.notify.fail('Enter a real email for the Paystack receipt.');
        return;
      }
    }

    this.busySub = true;
    const callbackUrl = `${window.location.origin}/dashboard/plan?sub=paid`;
    this.api
      .payShopSubscription(token, {
        plan: this.payPlan,
        method: this.payMethod,
        ...(this.payMethod === 'paystack'
          ? { email: this.payEmail.trim(), callbackUrl }
          : {}),
      })
      .subscribe({
        next: (response) => {
          this.posthog.capture('stall_plan_payment_started', {
            plan: this.payPlan,
            payment_method: this.payMethod,
          });
          if (this.payMethod === 'cash') {
            this.busySub = false;
            this.notify.ok(
              response.meta?.awaitingOjaApproval === false
                ? 'Cash plan recorded — subscription is active.'
                : 'Cash plan recorded. Subscription is active — wait for Oja to Approve live.',
            );
            this.seededFor = '';
            this.stall.load();
            return;
          }
          const url = response.meta?.checkoutUrl;
          if (url) {
            window.location.href = url;
            return;
          }
          this.busySub = false;
          this.notify.fail('Paystack did not return a checkout link. Use Cash for now, or ask Oja to check Paystack in Admin → Settings.');
        },
        error: (err) => {
          this.busySub = false;
          this.notify.fail(err?.error?.error?.message || 'Could not start stall plan payment.');
        },
      });
  }

  verifySubscriptionPay() {
    const token = this.stall.token;
    if (!token) return;
    this.busySub = true;
    this.api.verifyShopSubscription(token).subscribe({
      next: () => {
        this.busySub = false;
        this.notify.ok('Paystack plan verified — subscription active and stall approved for the market.');
        this.seededFor = '';
        this.stall.load();
      },
      error: (err) => {
        this.busySub = false;
        this.notify.fail(
          err?.error?.error?.message ||
            'Payment not confirmed yet. If you just paid, wait a moment and tap Verify payment.',
        );
      },
    });
  }
}