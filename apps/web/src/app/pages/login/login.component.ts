import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { PosthogService } from '../../core/posthog.service';
import { SessionService } from '../../core/session.service';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { AuthDoorsComponent } from '../../ui/auth-doors/auth-doors.component';
import { FieldComponent } from '../../ui/field/field.component';

type Mode = 'login' | 'forgot' | 'reset';

@Component({
  selector: 'app-login',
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
  templateUrl: './login.component.html',
})
export class LoginComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly posthog = inject(PosthogService);
  mode: Mode = 'login';
  phone = '';
  /** Email or phone for forgot / reset. */
  identifier = '';
  password = '';
  code = '';
  confirm = '';
  error = '';
  info = '';
  busy = false;

  showForgot() {
    this.mode = 'forgot';
    this.error = '';
    this.info = '';
    this.code = '';
    this.password = '';
    this.confirm = '';
    if (!this.identifier.trim() && this.phone.trim()) {
      this.identifier = this.phone.trim();
    }
  }

  showLogin() {
    this.mode = 'login';
    this.error = '';
    this.info = '';
    this.code = '';
  }

  submit() {
    if (this.mode === 'forgot') {
      this.requestCode();
      return;
    }
    if (this.mode === 'reset') {
      this.resetPassword();
      return;
    }
    this.error = '';
    this.info = '';
    this.busy = true;
    this.api.login({ phone: this.phone, password: this.password }).subscribe({
      next: (auth) => {
        this.busy = false;
        this.session.save(auth.jwt, auth.user);
        this.posthog.capture('user_logged_in', { role: 'seller' });
        this.posthog.log('seller login succeeded', { role: 'seller' });
        this.router.navigateByUrl('/dashboard');
      },
      error: (err) => {
        this.busy = false;
        this.posthog.log('seller login failed', { role: 'seller', http_status: Number(err?.status) || 0 }, 'warn');
        const msg = String(err?.error?.error?.message || err?.error?.message || '');
        if (/not found|no seller/i.test(msg)) {
          this.error = 'No seller account for that phone. Sign up as a stall first, or check the number.';
          return;
        }
        if (/password|invalid|match/i.test(msg)) {
          this.error = 'That phone and password did not match a shop. Try Forgot password.';
          return;
        }
        this.error = msg || 'That phone and password did not match a shop.';
      },
    });
  }

  private requestCode() {
    this.error = '';
    this.info = '';
    if (!this.identifier.trim()) {
      this.error = 'Enter the stall email or phone number.';
      return;
    }
    this.busy = true;
    this.api.sellerForgotPassword(this.identifier).subscribe({
      next: (response) => {
        this.busy = false;
        this.info = response.data?.message || 'If that stall exists, a reset code was sent.';
        this.mode = 'reset';
      },
      error: (err) => {
        this.busy = false;
        this.error =
          err?.error?.error?.message ||
          'Could not start reset. Ask Oja admin from Ops → stall peek, or try again.';
      },
    });
  }

  private resetPassword() {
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
      this.error = 'Enter the 6-digit code from email or SMS.';
      return;
    }
    this.busy = true;
    this.api
      .sellerResetPassword({
        identifier: this.identifier,
        code: this.code.trim(),
        password: this.password,
      })
      .subscribe({
        next: (auth) => {
          this.busy = false;
          this.session.save(auth.jwt, auth.user);
          this.router.navigateByUrl('/dashboard');
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not reset that password.';
        },
      });
  }
}
