import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { assetUrl } from '../../core/media';
import { SessionService } from '../../core/session.service';
import { ThemeService } from '../../core/theme.service';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-header',
  imports: [RouterLink, FormsModule, AvatarComponent, InputTextModule],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
})
export class HeaderComponent {
  protected readonly session = inject(SessionService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  query = '';

  get name() {
    const user = this.session.user();
    return user?.displayName || user?.username || 'Oja';
  }

  get avatarSrc() {
    return assetUrl(this.session.user()?.avatar);
  }

  get deskLink() {
    return this.session.isBuyer() ? '/account' : '/dashboard';
  }

  get deskLabel() {
    return this.session.isBuyer() ? 'Student desk' : 'Desk';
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
