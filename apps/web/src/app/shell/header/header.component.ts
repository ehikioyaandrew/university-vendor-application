import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { University } from '../../core/models';
import { assetUrl } from '../../core/media';
import { SessionService } from '../../core/session.service';
import { ThemeService } from '../../core/theme.service';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-header',
  imports: [RouterLink, FormsModule, AvatarComponent, InputTextModule, DialogModule],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
})
export class HeaderComponent {
  protected readonly session = inject(SessionService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  query = '';
  campusOpen = false;
  universities: University[] = [];
  campusId = '';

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

  get campusName() {
    return this.universities.find((row) => row.documentId === this.campusId)?.name ?? '';
  }

  get campusAria() {
    return this.campusName ? `Campus settings, ${this.campusName}` : 'Campus settings';
  }

  constructor() {
    this.api.universities().subscribe({ next: (response) => (this.universities = response.data ?? []) });
    this.route.queryParamMap.subscribe((params) => {
      this.campusId = params.get('campus') ?? '';
    });
  }

  setCampus(id: string) {
    this.campusOpen = false;
    this.router.navigate(['/market'], {
      queryParams: { campus: id || null },
      queryParamsHandling: 'merge',
    });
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
