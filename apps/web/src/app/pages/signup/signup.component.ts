import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { PosthogService } from '../../core/posthog.service';
import { SessionService } from '../../core/session.service';
import { StallPlanOption, University } from '../../core/models';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { AuthDoorsComponent } from '../../ui/auth-doors/auth-doors.component';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-signup',
  imports: [
    AuthStageComponent,
    AuthDoorsComponent,
    FormsModule,
    RouterLink,
    FieldComponent,
    ButtonModule,
    InputTextModule,
    PasswordModule,
    SelectModule,
    MessageModule,
    DecimalPipe,
  ],
  templateUrl: './signup.component.html',
})
export class SignupComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly posthog = inject(PosthogService);

  universities: University[] = [];
  plans: StallPlanOption[] = [];
  university = '';
  name = '';
  phone = '';
  email = '';
  password = '';
  shop = '';
  spot = '';
  plan: 'semester' | 'yearly' | 'monthly' = 'semester';
  error = '';
  busy = false;

  constructor() {
    this.api.universities().subscribe({
      next: (response) => {
        this.universities = response.data ?? [];
        this.university = this.universities[0]?.documentId ?? '';
      },
      error: () => (this.error = 'The market API is not running yet.'),
    });
    this.api.stallPlans().subscribe({
      next: (response) => {
        this.plans = response.data?.plans ?? [];
        if (!this.plans.some((row) => row.id === this.plan)) {
          this.plan = this.plans[0]?.id ?? 'semester';
        }
      },
      error: () => {
        this.plans = [
          {
            id: 'semester',
            label: 'Per semester',
            amountNaira: 5000,
            blurb: '₦5,000 clear per semester — keeps your stall live for the term.',
          },
          {
            id: 'yearly',
            label: 'Full year',
            amountNaira: 9000,
            blurb: 'Two semesters in one go — a little less than paying twice.',
          },
        ];
      },
    });
  }

  get selectedPlan() {
    return this.plans.find((row) => row.id === this.plan) ?? null;
  }

  get submitLabel() {
    if (this.busy) return 'Opening your stall…';
    return 'Create my shop';
  }

  submit() {
    this.error = '';
    this.busy = true;
    this.api
      .register({ phone: this.phone, password: this.password, name: this.name, email: this.email })
      .subscribe({
        next: (auth) => {
          this.session.save(auth.jwt, auth.user);
          this.posthog.capture('seller_signed_up', { plan: this.plan });
          this.api
            .openShop(auth.jwt, {
              name: this.shop,
              spot: this.spot,
              university: this.university,
              subscriptionPlan: this.plan,
            })
            .subscribe({
              next: (created) => {
                this.posthog.capture('shop_created', { plan: this.plan, campus_id: this.university });
                if (created.meta?.needsSubscriptionPay) {
                  this.startSubscriptionPay(auth.jwt);
                  return;
                }
                this.busy = false;
                this.router.navigateByUrl('/dashboard');
              },
              error: (err) => {
                this.busy = false;
                this.error = err?.error?.error?.message ?? 'The account was created, but the shop was not.';
              },
            });
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message ?? 'Sign up failed. Use a phone number that is not already on Oja.';
        },
      });
  }

  private startSubscriptionPay(token: string) {
    const email = this.email.trim();
    const callbackUrl = `${window.location.origin}/dashboard/plan?sub=paid`;
    this.api.payShopSubscription(token, { plan: this.plan, email, callbackUrl }).subscribe({
      next: (response) => {
        const url = response.meta?.checkoutUrl;
        if (url) {
          window.location.href = url;
          return;
        }
        this.busy = false;
        this.router.navigateByUrl('/dashboard/plan?sub=pay');
      },
      error: (err) => {
        this.busy = false;
        // Stall exists; seller can finish payment from Settings.
        this.error =
          err?.error?.error?.message ||
          'Shop created. Open Plan to pay your stall plan when Paystack is ready.';
        this.router.navigateByUrl('/dashboard/plan?sub=pay');
      },
    });
  }
}
