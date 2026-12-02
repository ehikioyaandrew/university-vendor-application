import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { SessionService } from '../../core/session.service';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-header',
  imports: [RouterLink, FormsModule, AvatarComponent, InputTextModule],
  templateUrl: './header.component.html',
})
export class HeaderComponent {
  protected readonly session = inject(SessionService);
  private readonly router = inject(Router);
  query = '';

  get name() {
    const user = this.session.user();
    return user?.displayName || user?.username || 'Oja';
  }

  get deskLink() {
    return this.session.isBuyer() ? '/account' : '/dashboard';
  }

  get deskLabel() {
    return this.session.isBuyer() ? 'My desk' : 'Desk';
  }

  search() {
    this.router.navigate(['/market'], {
      queryParams: { q: this.query.trim() || null },
      queryParamsHandling: 'merge',
    });
  }

  logout() {
    this.session.clear();
    this.router.navigateByUrl('/');
  }
}
