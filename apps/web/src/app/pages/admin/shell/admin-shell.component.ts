import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ButtonModule, AvatarModule],
  templateUrl: './admin-shell.component.html',
  styleUrl: './admin-shell.component.scss',
})
export class AdminShellComponent {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  get ready() {
    return !!this.session.token();
  }

  get name() {
    return this.session.user()?.displayName || this.session.user()?.email || 'Admin';
  }

  get initial() {
    return (this.name[0] || 'O').toUpperCase();
  }

  logout() {
    this.session.clear();
    this.router.navigateByUrl('/ops/login');
  }
}
