import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { SessionService } from '../../core/session.service';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-buyer-login',
  imports: [
    AuthStageComponent,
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

  mode: 'login' | 'register' = 'login';
  name = '';
  phone = '';
  password = '';
  error = '';
  busy = false;

  constructor() {
    if (this.route.snapshot.queryParamMap.get('register') === '1') {
      this.mode = 'register';
    }
  }

  private nextUrl() {
    const raw = this.route.snapshot.queryParamMap.get('next') || '/orders';
    return raw.startsWith('/') ? raw : '/orders';
  }

  toggleMode() {
    this.mode = this.mode === 'login' ? 'register' : 'login';
    this.error = '';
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

  private finish(jwt: string, user: Parameters<SessionService['save']>[1]) {
    this.session.save(jwt, user);
    this.busy = false;
    this.notify.ok(this.mode === 'register' ? 'Welcome to Oja.' : 'Signed in.');
    void this.router.navigateByUrl(this.nextUrl());
  }
}
