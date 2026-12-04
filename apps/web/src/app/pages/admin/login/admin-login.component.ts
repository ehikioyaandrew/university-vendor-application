import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../../core/api.service';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

@Component({
  selector: 'app-admin-login',
  imports: [FormsModule, RouterLink, FieldComponent, ButtonModule, InputTextModule, PasswordModule, MessageModule],
  templateUrl: './admin-login.component.html',
  styleUrl: './admin-login.component.scss',
})
export class AdminLoginComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  email = 'admin@oja.local';
  password = '';
  error = '';
  busy = false;

  /** Fix common typos like admin@poja.local / admin@ojo.local. */
  private normalizeAdminIdentifier(raw: string) {
    const value = String(raw || '').trim().toLowerCase();
    if (!value) return 'admin@oja.local';
    if (value === 'ojaadmin' || value === 'admin') return 'admin@oja.local';
    if (/@p?oja\.local$/.test(value) || /@ojo\.local$/.test(value) || /@poja\.local$/.test(value)) {
      return 'admin@oja.local';
    }
    return value;
  }

  submit() {
    this.error = '';
    this.busy = true;
    const email = this.normalizeAdminIdentifier(this.email);
    this.email = email;
    this.api.loginAdmin({ email, password: this.password }).subscribe({
      next: (auth) => {
        this.session.save(auth.jwt, auth.user);
        this.busy = false;
        this.router.navigateByUrl('/ops');
      },
      error: () => {
        this.busy = false;
        this.error =
          'That admin email and password did not match. Use admin@oja.local / adminsecret (Oja control room — not the Strapi /admin panel user).';
      },
    });
  }
}
