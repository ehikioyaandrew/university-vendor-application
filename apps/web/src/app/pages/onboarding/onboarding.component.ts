import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { University } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { PhoneStageComponent } from '../../shell/phone-stage/phone-stage.component';

@Component({
  selector: 'app-onboarding',
  imports: [PhoneStageComponent, FormsModule],
  templateUrl: './onboarding.component.html',
})
export class OnboardingComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);

  step = 1;
  readonly totalSteps = 3;
  campuses: University[] = [];
  universityId = '';
  name = '';
  phone = '';
  busy = false;

  get progress() {
    return Array.from({ length: this.totalSteps }, (_, i) => i + 1 <= this.step);
  }

  get campusName() {
    return this.campuses.find((row) => row.documentId === this.universityId)?.name || 'Selected campus';
  }

  constructor() {
    const token = this.session.token();
    if (!token || !this.session.isBuyer()) {
      void this.router.navigate(['/buy'], { queryParams: { next: '/onboarding' } });
      return;
    }
    const user = this.session.user();
    this.name = user?.displayName || '';
    this.phone = user?.phone || '';
    this.universityId = user?.university?.documentId || this.session.campusId() || '';

    this.api.universities().subscribe({
      next: (response) => (this.campuses = response.data ?? []),
      error: () => this.notify.fail('Could not load campuses.'),
    });

    this.api.buyerMe(token).subscribe({
      next: (response) => {
        this.session.save(token, response.data);
        this.name = response.data.displayName || this.name;
        this.phone = response.data.phone || this.phone;
        this.universityId = response.data.university?.documentId || this.universityId;
        if (response.data.profileComplete) {
          void this.router.navigateByUrl(this.nextUrl());
        }
      },
      error: () => undefined,
    });
  }

  private nextUrl() {
    const raw = this.route.snapshot.queryParamMap.get('next') || '/account';
    return raw.startsWith('/') ? raw : '/account';
  }

  signOut() {
    this.session.clear();
    void this.router.navigateByUrl('/buy');
  }

  continueFromCampus() {
    if (!this.universityId) {
      this.notify.fail('Pick the campus where you shop.');
      return;
    }
    this.session.rememberCampus(this.universityId);
    this.step = 2;
  }

  continueFromDetails() {
    const name = this.name.trim();
    const phone = this.phone.trim();
    if (name.length < 2) {
      this.notify.fail('Add the name stalls should see on your orders.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      this.notify.fail('Add a Nigerian phone so stalls can reach you at pickup.');
      return;
    }
    this.step = 3;
  }

  finish() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api
      .updateBuyerProfile(token, {
        displayName: this.name.trim(),
        phone: this.phone.trim(),
        university: this.universityId,
      })
      .subscribe({
        next: (response) => {
          this.session.save(token, response.data);
          this.session.rememberCampus(response.data.university?.documentId);
          this.busy = false;
          this.notify.ok('Profile ready — go shop the stalls.');
          void this.router.navigateByUrl(this.nextUrl());
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save your profile.');
        },
      });
  }
}
