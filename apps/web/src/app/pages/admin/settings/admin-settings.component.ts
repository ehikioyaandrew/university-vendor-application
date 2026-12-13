import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { PasswordModule } from 'primeng/password';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AdminSettings } from '../../../core/models';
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
  ],
  templateUrl: './admin-settings.component.html',
  styleUrl: './admin-settings.component.scss',
})
export class AdminSettingsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);

  settings: AdminSettings | null = null;
  smsSecretKey = '';
  paystackSecretKey = '';
  whatsappToken = '';
  paystackModes = [
    { id: 'test' as const, label: 'Test' },
    { id: 'live' as const, label: 'Live' },
  ];
  testPhone = '';
  testMessage = 'Oja WhatsApp test — control room is connected.';
  testTemplate = 'oja_order_paid';
  testingWa = false;
  busy = false;
  smsModes = [
    { id: 'sandbox' as const, label: 'Sandbox' },
    { id: 'live' as const, label: 'Live' },
  ];
  readonly orderTemplateBody =
    'New paid order on Oja for {{1}}. Buyer {{2}} paid NGN {{3}}. Ref {{4}}. Open the Oja app.';

  constructor() {
    this.load();
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminSettings(token).subscribe({
      next: (response) => {
        const data = response.data;
        if (data && !String(data.whatsappOrderTemplate || '').trim()) {
          data.whatsappOrderTemplate = 'oja_order_paid';
        }
        if (data && !String(data.whatsappTemplateLanguage || '').trim()) {
          data.whatsappTemplateLanguage = 'en';
        }
        if (data && data.semesterPlanNaira == null && data.monthlyPlanNaira != null) {
          data.semesterPlanNaira = data.monthlyPlanNaira;
        }
        this.settings = data;
      },
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load settings.'),
    });
  }

  save() {
    const token = this.session.token();
    if (!token || !this.settings) return;
    this.busy = true;
    this.api
      .adminSaveSettings(token, {
        paystackEnabled: !!this.settings.paystackEnabled,
        paystackMode: this.settings.paystackMode || 'test',
        paystackPublicKey: this.settings.paystackPublicKey || '',
        ojaFeePercent: this.settings.ojaFeePercent,
        buyerFeeEnabled: this.settings.buyerFeeEnabled,
        buyerFeeFlatNaira: this.settings.buyerFeeFlatNaira,
        buyerFeePercent: this.settings.buyerFeePercent,
        buyerFeeCapNaira: this.settings.buyerFeeCapNaira,
        buyerFeeMinNetNaira: this.settings.buyerFeeMinNetNaira ?? 20,
        deliveryFeeNaira: this.settings.deliveryFeeNaira ?? 400,
        deliveryMinCartNaira: this.settings.deliveryMinCartNaira ?? 1500,
        ojaDeliveryCutPercent: this.settings.ojaDeliveryCutPercent ?? 20,
        vendorMinWithdrawNaira: this.settings.vendorMinWithdrawNaira ?? 3000,
        runnerMinWithdrawNaira: this.settings.runnerMinWithdrawNaira ?? 2500,
        semesterPlanNaira:
          this.settings.semesterPlanNaira ?? this.settings.monthlyPlanNaira,
        monthlyPlanNaira:
          this.settings.semesterPlanNaira ?? this.settings.monthlyPlanNaira,
        yearlyPlanNaira: this.settings.yearlyPlanNaira,
        smsEnabled: this.settings.smsEnabled,
        smsMode: this.settings.smsMode,
        smsSenderId: this.settings.smsSenderId,
        whatsappEnabled: this.settings.whatsappEnabled,
        whatsappPhoneNumberId: this.settings.whatsappPhoneNumberId,
        whatsappBusinessAccountId: this.settings.whatsappBusinessAccountId,
        whatsappVerifyToken: this.settings.whatsappVerifyToken,
        whatsappOrderTemplate: this.settings.whatsappOrderTemplate,
        whatsappTemplateLanguage: this.settings.whatsappTemplateLanguage,
        ...(this.smsSecretKey.trim() ? { smsSecretKey: this.smsSecretKey.trim() } : {}),
        ...(this.paystackSecretKey.trim()
          ? { paystackSecretKey: this.paystackSecretKey.trim() }
          : {}),
        ...(this.whatsappToken.trim() ? { whatsappAccessToken: this.whatsappToken.trim() } : {}),
      })
      .subscribe({
        next: (response) => {
          this.settings = response.data;
          this.smsSecretKey = '';
          this.paystackSecretKey = '';
          this.whatsappToken = '';
          this.busy = false;
          this.notify.ok('Settings saved. Payments on Money; SMS on Messages; WhatsApp test below.');
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save settings.');
        },
      });
  }

  testWhatsApp() {
    const token = this.session.token();
    if (!token || !this.testPhone.trim()) {
      this.notify.fail('Enter a phone to smoke-test WhatsApp.');
      return;
    }
    this.testingWa = true;
    const template = this.testTemplate.trim();
    // oja_order_paid body: stall, buyer, amount, ref — Meta rejects the send if these are missing.
    const bodyParams = template
      ? ['Test Stall', 'Test Buyer', '1,500', 'OJA-TEST']
      : undefined;
    this.api
      .adminTestWhatsApp(token, {
        phone: this.testPhone.trim(),
        message: this.testMessage.trim(),
        ...(template
          ? {
              template,
              language: this.settings?.whatsappTemplateLanguage || 'en',
              bodyParams,
            }
          : {}),
      })
      .subscribe({
        next: (response) => {
          this.testingWa = false;
          this.notify.ok(
            response.data.template
              ? `Template sent to ${response.data.to}.`
              : `WhatsApp text sent to ${response.data.to}.`,
          );
        },
        error: (err) => {
          this.testingWa = false;
          this.notify.fail(err?.error?.error?.message || 'WhatsApp test failed.');
        },
      });
  }
}
