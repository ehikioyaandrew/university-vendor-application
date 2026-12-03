import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { AuthUser, SocialStatus } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { PhoneStageComponent } from '../../shell/phone-stage/phone-stage.component';

@Component({
  selector: 'app-buyer-login',
  imports: [PhoneStageComponent, FormsModule, RouterLink, PasswordModule, MessageModule],
  templateUrl: './buyer-login.component.html',
})
export class BuyerLoginComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);

  mode: 'login' | 'register' = 'login';
  name = '';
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
  }

  startSocial(provider: 'google' | 'facebook') {
    if (provider === 'google' && !this.providers.google) {
      this.notify.warn('Google sign-in needs GOOGLE_CLIENT_ID / SECRET on the API. Phone login works now.');
      return;
    }
    if (provider === 'facebook' && !this.providers.facebook) {
      this.notify.warn('Facebook sign-in needs FACEBOOK_APP_ID / SECRET on the API. Phone login works now.');
      return;
    }
    this.socialBusy = true;
    window.location.href = this.api.socialConnectUrl(provider, this.nextUrl());
  }

  submit() {
    const phone = this.phone.trim();
    const password = this.password;
    if (!phone || !password) {
      this.error = 'Phone and password are required.';
      return;
    }
    this.busy = true;
    this.error = '';

    if (this.mode === 'register') {
      const name = this.name.trim();
      if (name.length < 2) {
        this.busy = false;
        this.error = 'Add your name to create a student account.';
        return;
      }
      this.api.registerBuyer({ phone, password, name }).subscribe({
        next: (auth) => this.finish(auth.jwt, auth.user),
        error: () => {
          this.api.loginBuyer({ phone, password }).subscribe({
            next: (auth) => this.finish(auth.jwt, auth.user),
            error: () => {
              this.busy = false;
              this.error = 'Could not create that account. Try another phone, or log in if you already shop on Oja.';
            },
          });
        },
      });
      return;
    }

    this.api.loginBuyer({ phone, password }).subscribe({
      next: (auth) => this.finish(auth.jwt, auth.user),
      error: () => {
        this.busy = false;
        this.error = 'That phone and password did not match a student account.';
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
