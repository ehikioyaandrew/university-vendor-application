import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { AuthUser, SocialStatus } from '../../core/models';
import { PosthogService } from '../../core/posthog.service';
import { SessionService } from '../../core/session.service';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { AuthDoorsComponent } from '../../ui/auth-doors/auth-doors.component';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-buyer-login',
  imports: [
    AuthStageComponent,
    AuthDoorsComponent,
    FormsModule,
    RouterLink,
    FieldComponent,
    ButtonModule,
    InputTextModule,
    PasswordModule,
    MessageModule,
  ],
  templateUrl: './buyer-login.component.html',
})
export class BuyerLoginComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);

  mode: 'login' | 'register' = 'login';
  name = '';
  email = '';
  phone = '';
  password = '';
  error = '';
  busy = false;
  socialBusy = false;
  providers: SocialStatus = { google: false, facebook: false, connectBase: '/api/connect' };

  constructor() {
    if (this.route.snapshot.queryParamMap.get('register') === '1') {
      this.mode = 'register';
    }
    if (this.session.token() && this.session.isBuyer()) {
      void this.router.navigateByUrl(this.session.needsProfile() ? '/onboarding' : this.nextUrl());
      return;
    }
    this.api.socialStatus().subscribe({
      next: (response) => (this.providers = response.data),
      error: () => undefined,
    });
  }

  private nextUrl() {
    const raw = this.route.snapshot.queryParamMap.get('next') || '/account';
    return raw.startsWith('/') ? raw : '/account';
  }

  toggleMode() {
    this.mode = this.mode === 'login' ? 'register' : 'login';
    this.error = '';
    if (this.mode === 'register') {
      this.name = '';
      this.email = '';
      this.phone = '';
      this.password = '';
    }
  }

  startSocial(provider: 'google' | 'facebook') {
    if (provider === 'google' && !this.providers.google) {
      this.notify.warn('Google sign-in is not configured yet. Use email for now.');
      return;
    }
    if (provider === 'facebook' && !this.providers.facebook) {
      this.notify.warn('Facebook sign-in is not configured yet. Use email for now.');
      return;
    }
    this.socialBusy = true;
    window.location.href = this.api.socialConnectUrl(provider, this.nextUrl());
  }

  submit() {
    const phone = this.phone.trim();
    const password = this.password;
    if (!phone || !password) {
      this.error =
        this.mode === 'login' ? 'Phone or email, and password are required.' : 'Phone and password are required.';
      return;
    }
    this.busy = true;
    this.error = '';

    if (this.mode === 'register') {
      const name = this.name.trim();
      const email = this.email.trim();
      if (name.length < 2) {
        this.busy = false;
        this.error = 'Add your name to create a student account.';
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        this.busy = false;
        this.error = 'Add a real email address.';
        return;
      }
      this.api.registerBuyer({ phone, password, name, email }).subscribe({
        next: (auth) => {
          this.finish(auth.jwt, auth.user);
          this.posthog.capture('buyer_signed_up', { source: 'buyer_login_page' });
        },
        error: (err) => {
          this.busy = false;
          this.error =
            err?.error?.error?.message ||
            'Could not create that account. Try another email or phone, or log in if you already shop on Oja.';
        },
      });
      return;
    }

    const payload = phone.includes('@')
      ? { email: phone, password }
      : { phone, password };

    this.api.loginBuyer(payload).subscribe({
      next: (auth) => {
        this.finish(auth.jwt, auth.user);
        this.posthog.capture('user_logged_in', { role: 'buyer' });
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'That phone/email and password did not match a student account.';
      },
    });
  }

  private finish(jwt: string, user: AuthUser) {
    this.session.save(jwt, { ...user, profileComplete: user.profileComplete ?? false });
    this.api.buyerMe(jwt).subscribe({
      next: (response) => {
        this.session.save(jwt, response.data);
        this.busy = false;
        this.notify.ok(this.mode === 'register' ? 'Welcome — finish your campus profile.' : 'Signed in.');
        void this.router.navigateByUrl(
          this.session.needsProfile()
            ? `/onboarding?next=${encodeURIComponent(this.nextUrl())}`
            : this.nextUrl(),
        );
      },
      error: () => {
        this.busy = false;
        this.notify.ok(this.mode === 'register' ? 'Welcome — finish your campus profile.' : 'Signed in.');
        void this.router.navigateByUrl(
          this.session.needsProfile()
            ? `/onboarding?next=${encodeURIComponent(this.nextUrl())}`
            : this.nextUrl(),
        );
      },
    });
  }
}
