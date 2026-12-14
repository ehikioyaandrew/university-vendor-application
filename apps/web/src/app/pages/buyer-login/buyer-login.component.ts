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

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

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

  mode: Mode = 'login';
  name = '';
  email = '';
  phone = '';
  /** Email or phone for forgot / reset. */
  identifier = '';
  password = '';
  confirm = '';
  code = '';
  verifyCode = '';
  verifyHint = '';
  error = '';
  info = '';
  busy = false;
  socialBusy = false;
  providers: SocialStatus = { google: false, facebook: false, connectBase: '/api/connect' };

  constructor() {
    const verifyEmail = this.route.snapshot.queryParamMap.get('verify');
    if (verifyEmail) {
      this.openVerify(verifyEmail, `Enter the code we sent to ${verifyEmail}.`);
    } else if (this.route.snapshot.queryParamMap.get('register') === '1') {
      this.mode = 'register';
    } else if (this.route.snapshot.queryParamMap.get('forgot') === '1') {
      this.showForgot();
    }
    if (this.session.token() && this.session.isBuyer()) {
      void this.router.navigateByUrl(this.afterAuthUrl());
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

  private afterAuthUrl() {
    if (this.session.needsProfile()) {
      return `/onboarding?next=${encodeURIComponent(this.nextUrl())}`;
    }
    return this.nextUrl();
  }

  toggleMode() {
    this.mode = this.mode === 'login' ? 'register' : 'login';
    this.error = '';
    this.info = '';
    this.verifyCode = '';
    this.verifyHint = '';
    this.code = '';
    this.confirm = '';
    if (this.mode === 'register') {
      this.name = '';
      this.email = '';
      this.phone = '';
      this.password = '';
    }
  }

  showForgot() {
    this.mode = 'forgot';
    this.error = '';
    this.info = '';
    this.code = '';
    this.password = '';
    this.confirm = '';
    if (!this.identifier.trim()) {
      const hint = this.phone.trim() || this.email.trim();
      if (hint) this.identifier = hint;
    }
  }

  showLogin() {
    this.mode = 'login';
    this.error = '';
    this.info = '';
    this.code = '';
    this.verifyCode = '';
    this.verifyHint = '';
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

  private openVerify(email: string, message?: string) {
    this.mode = 'verify';
    this.email = email;
    this.verifyCode = '';
    this.verifyHint = message || `We sent a 6-digit code to ${email}.`;
    this.error = '';
    this.info = '';
    this.busy = false;
  }

  submit() {
    if (this.mode === 'verify') {
      this.submitVerify();
      return;
    }
    if (this.mode === 'forgot') {
      this.requestResetCode();
      return;
    }
    if (this.mode === 'reset') {
      this.submitReset();
      return;
    }

    const phone = this.phone.trim();
    const password = this.password;
    if (!phone || !password) {
      this.error =
        this.mode === 'login' ? 'Phone or email, and password are required.' : 'Phone and password are required.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.info = '';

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
      const campus = this.session.campusId() || undefined;
      this.api.registerBuyer({ phone, password, name, email, university: campus }).subscribe({
        next: (auth) => {
          if ('needsEmailVerification' in auth && auth.needsEmailVerification) {
            this.openVerify(auth.email, auth.message);
            this.notify.ok('Check your email for a verification code.');
            this.posthog.capture('buyer_verify_email_sent', { source: 'buyer_login_page' });
            return;
          }
          this.finish((auth as { jwt: string; user: AuthUser }).jwt, (auth as { jwt: string; user: AuthUser }).user);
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
        const body = err?.error;
        if (body?.needsEmailVerification && body?.email) {
          this.openVerify(body.email, 'Verify your email before signing in.');
          this.resendCode(false);
          return;
        }
        this.error = body?.error?.message || 'That phone/email and password did not match a student account.';
      },
    });
  }

  private requestResetCode() {
    this.error = '';
    this.info = '';
    if (!this.identifier.trim()) {
      this.error = 'Enter the email or phone on your student account.';
      return;
    }
    this.busy = true;
    this.api.buyerForgotPassword(this.identifier).subscribe({
      next: (response) => {
        this.busy = false;
        this.info = response.data?.message || 'If that student account exists, a reset code was sent.';
        this.mode = 'reset';
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'Could not send a reset code. Try again shortly.';
      },
    });
  }

  private submitReset() {
    this.error = '';
    this.info = '';
    if (this.password.length < 6) {
      this.error = 'New password must be at least 6 characters.';
      return;
    }
    if (this.password !== this.confirm) {
      this.error = 'Passwords do not match.';
      return;
    }
    if (!/^\d{6}$/.test(this.code.trim())) {
      this.error = 'Enter the 6-digit code from your email.';
      return;
    }
    this.busy = true;
    this.api
      .buyerResetPassword({
        identifier: this.identifier,
        code: this.code.trim(),
        password: this.password,
      })
      .subscribe({
        next: (auth) => {
          this.finish(auth.jwt, auth.user);
          this.posthog.capture('buyer_password_reset', { source: 'buyer_login_page' });
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not reset that password.';
        },
      });
  }

  submitVerify() {
    const email = this.email.trim().toLowerCase();
    const code = String(this.verifyCode || '').replace(/\D/g, '');
    if (!email || code.length !== 6) {
      this.error = 'Enter the 6-digit code from your email.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.api.verifyBuyerEmail({ email, code }).subscribe({
      next: (auth) => {
        this.finish(auth.jwt, auth.user);
        this.posthog.capture('buyer_email_verified', { source: 'buyer_login_page' });
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'That code did not work. Try again or resend.';
      },
    });
  }

  resendCode(notify = true) {
    const email = this.email.trim().toLowerCase();
    if (!email) return;
    this.busy = true;
    this.error = '';
    this.api.resendBuyerVerifyEmail(email).subscribe({
      next: (response) => {
        this.busy = false;
        this.verifyHint = response.data?.message || `We sent a new code to ${email}.`;
        if (notify) this.notify.ok(this.verifyHint);
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'Could not resend the code. Try again shortly.';
      },
    });
  }

  backFromVerify() {
    this.mode = 'login';
    this.verifyCode = '';
    this.verifyHint = '';
    this.error = '';
    this.info = '';
  }

  private finish(jwt: string, user: AuthUser) {
    this.session.save(jwt, { ...user, profileComplete: user.profileComplete ?? false });
    this.api.buyerMe(jwt).subscribe({
      next: (response) => {
        this.session.save(jwt, response.data);
        this.busy = false;
        this.notify.ok(
          this.mode === 'verify' || this.mode === 'register'
            ? 'Email confirmed — finish your campus profile.'
            : this.mode === 'reset'
              ? 'Password updated — you are in.'
              : 'Signed in.',
        );
        void this.router.navigateByUrl(this.afterAuthUrl());
      },
      error: () => {
        this.busy = false;
        this.notify.ok(
          this.mode === 'verify' || this.mode === 'register'
            ? 'Email confirmed — finish your campus profile.'
            : this.mode === 'reset'
              ? 'Password updated — you are in.'
              : 'Signed in.',
        );
        void this.router.navigateByUrl(this.afterAuthUrl());
      },
    });
  }
}
