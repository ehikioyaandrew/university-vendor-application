import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { University } from '../../core/models';
import { MediaAsset, assetUrl } from '../../core/media';
import { PosthogService } from '../../core/posthog.service';
import { SessionService } from '../../core/session.service';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-onboarding',
  imports: [AuthStageComponent, FormsModule, ButtonModule, SelectModule, FieldComponent],
  templateUrl: './onboarding.component.html',
})
export class OnboardingComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);

  step = 1;
  readonly totalSteps = 3;
  campuses: University[] = [];
  universityId = '';
  name = '';
  email = '';
  phone = '';
  avatar: MediaAsset | null = null;
  avatarId: number | null = null;
  busy = false;
  uploading = false;

  get progress() {
    return Array.from({ length: this.totalSteps }, (_, i) => i + 1 <= this.step);
  }

  get campusName() {
    return this.campuses.find((row) => row.documentId === this.universityId)?.name || 'Selected campus';
  }

  get avatarPreview() {
    return assetUrl(this.avatar);
  }

  /** Legacy synthetic emails can be replaced once during onboarding. */
  get emailLocked() {
    return this.session.hasRealEmail(this.email);
  }

  constructor() {
    const token = this.session.token();
    if (!token || !this.session.isBuyer()) {
      void this.router.navigate(['/buy'], { queryParams: { next: '/onboarding' } });
      return;
    }
    const user = this.session.user();
    this.name = user?.displayName || '';
    this.email = user?.email || '';
    this.phone = user?.phone || '';
    this.avatar = user?.avatar || null;
    this.avatarId = user?.avatar?.id ?? null;
    this.universityId = user?.university?.documentId || this.session.campusId() || '';

    this.api.universities().subscribe({
      next: (response) => (this.campuses = response.data ?? []),
      error: () => this.notify.fail('Could not load campuses.'),
    });

    this.api.buyerMe(token).subscribe({
      next: (response) => {
        this.session.save(token, response.data);
        this.name = response.data.displayName || this.name;
        this.email = response.data.email || this.email;
        this.phone = response.data.phone || this.phone;
        this.avatar = response.data.avatar || this.avatar;
        this.avatarId = response.data.avatar?.id ?? this.avatarId;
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

  onAvatarPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.notify.fail('Pick a photo image.');
      return;
    }
    const token = this.session.token();
    if (!token) return;
    this.uploading = true;
    this.api.upload(token, file).subscribe({
      next: (files) => {
        const uploaded = files?.[0] || null;
        this.avatar = uploaded;
        this.avatarId = uploaded?.id ?? null;
        this.uploading = false;
        if (!uploaded?.id) this.notify.fail('Could not upload that photo.');
      },
      error: (err) => {
        this.uploading = false;
        this.notify.fail(err?.error?.error?.message || 'Could not upload that photo.');
      },
    });
  }

  continueFromDetails() {
    const name = this.name.trim();
    const email = this.email.trim();
    const phone = this.phone.trim();
    if (name.length < 2) {
      this.notify.fail('Add the name stalls should see on your orders.');
      return;
    }
    if (!this.session.hasRealEmail(email)) {
      this.notify.fail('Add a real email so stalls and Oja can reach you.');
      return;
    }
    if (!this.avatarId) {
      this.notify.fail('Add a profile photo — stalls use it to recognize you at pickup.');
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
    if (!token || !this.avatarId) return;
    this.busy = true;
    this.api
      .updateBuyerProfile(token, {
        displayName: this.name.trim(),
        phone: this.phone.trim(),
        university: this.universityId,
        avatar: this.avatarId,
        ...(!this.emailLocked ? { email: this.email.trim() } : {}),
      })
      .subscribe({
        next: (response) => {
          this.session.save(token, response.data);
          this.session.rememberCampus(response.data.university?.documentId);
          this.busy = false;
          this.posthog.capture('buyer_profile_completed', { campus_id: response.data.university?.documentId });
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
