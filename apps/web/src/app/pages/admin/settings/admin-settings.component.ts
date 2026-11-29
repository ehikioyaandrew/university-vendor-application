import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ApiService } from '../../../core/api.service';
import { SquadSettings } from '../../../core/models';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

@Component({
  selector: 'app-admin-settings',
  imports: [
    FormsModule,
    FieldComponent,
    ButtonModule,
    InputTextModule,
    InputNumberModule,
    PasswordModule,
    SelectButtonModule,
    ToggleSwitchModule,
    MessageModule,
  ],
  templateUrl: './admin-settings.component.html',
  styleUrl: './admin-settings.component.scss',
})
export class AdminSettingsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  settings: SquadSettings | null = null;
  secretKey = '';
  busy = false;
  note = '';
  error = '';
  modes = [
    { id: 'sandbox' as const, label: 'Sandbox' },
    { id: 'live' as const, label: 'Live' },
  ];

  constructor() {
    this.load();
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminSettings(token).subscribe({
      next: (response) => (this.settings = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load settings.'),
    });
  }

  save() {
    const token = this.session.token();
    if (!token || !this.settings) return;
    this.busy = true;
    this.note = '';
    this.error = '';
    this.api
      .adminSaveSettings(token, {
        squadEnabled: this.settings.squadEnabled,
        squadMode: this.settings.squadMode,
        squadPublicKey: this.settings.squadPublicKey,
        ojaFeePercent: this.settings.ojaFeePercent,
        monthlyPlanNaira: this.settings.monthlyPlanNaira,
        yearlyPlanNaira: this.settings.yearlyPlanNaira,
        squadSmsEnabled: this.settings.squadSmsEnabled,
        squadSenderId: this.settings.squadSenderId,
        ...(this.secretKey.trim() ? { squadSecretKey: this.secretKey.trim() } : {}),
      })
      .subscribe({
        next: (response) => {
          this.settings = response.data;
          this.secretKey = '';
          this.busy = false;
          this.note = 'Squad settings saved. Payments on Money; SMS on Messages.';
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not save settings.';
        },
      });
  }
}
