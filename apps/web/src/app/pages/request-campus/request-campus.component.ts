import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { AuthStageComponent } from '../../shell/auth-stage/auth-stage.component';
import { FieldComponent } from '../../ui/field/field.component';

type Intent = 'buy' | 'sell' | 'both';

@Component({
  selector: 'app-request-campus',
  imports: [AuthStageComponent, FormsModule, ButtonModule, FieldComponent, RouterLink],
  templateUrl: './request-campus.component.html',
})
export class RequestCampusComponent {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  schoolName = '';
  cityOrState = '';
  email = '';
  intent: Intent = 'buy';
  busy = false;
  done = false;

  setIntent(value: Intent) {
    this.intent = value;
  }

  submit() {
    const schoolName = this.schoolName.trim();
    const cityOrState = this.cityOrState.trim();
    const email = this.email.trim();
    if (schoolName.length < 3) {
      this.notify.fail('Add your school name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.notify.fail('Add a real email so we can reach you.');
      return;
    }
    this.busy = true;
    this.api
      .submitCampusRequest({
        schoolName,
        cityOrState: cityOrState || undefined,
        email,
        intent: this.intent,
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.done = true;
          this.notify.ok('You’re on the waitlist.');
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save that request.');
        },
      });
  }

  goHome() {
    void this.router.navigateByUrl('/');
  }
}
