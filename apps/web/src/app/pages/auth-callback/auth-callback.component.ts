import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { SessionService } from '../../core/session.service';
import { PhoneStageComponent } from '../../shell/phone-stage/phone-stage.component';

@Component({
  selector: 'app-auth-callback',
  imports: [PhoneStageComponent],
  template: `
    <app-phone-stage>
      <div class="grid flex-1 content-center gap-3 py-16 text-center">
        <h1 class="m-0 font-display text-3xl tracking-tighter">Signing you in…</h1>
        <p class="m-0 font-semibold text-oja-muted">{{ message }}</p>
      </div>
    </app-phone-stage>
  `,
})
export class AuthCallbackComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);
  message = 'Finishing Google / Facebook connect.';

  constructor() {
    const params = this.route.snapshot.queryParamMap;
    const jwt = params.get('jwt') || params.get('access_token');
    const nextRaw = params.get('next') || '/account';
    const next = nextRaw.startsWith('/') ? nextRaw : '/account';

    if (!jwt) {
      this.message = 'No login token came back. Try phone login instead.';
      this.notify.fail(this.message);
      void this.router.navigate(['/buy'], { queryParams: { next } });
      return;
    }

    this.session.save(jwt, {
      id: 0,
      username: 'student',
      email: '',
      profileComplete: false,
      provider: 'google',
    });

    this.api.buyerMe(jwt).subscribe({
      next: (response) => {
        this.session.save(jwt, response.data);
        this.notify.ok('Signed in.');
        void this.router.navigateByUrl(
          this.session.needsProfile() ? `/onboarding?next=${encodeURIComponent(next)}` : next,
        );
      },
      error: () => {
        this.notify.warn('Signed in — finish your campus profile next.');
        void this.router.navigateByUrl(`/onboarding?next=${encodeURIComponent(next)}`);
      },
    });
  }
}
