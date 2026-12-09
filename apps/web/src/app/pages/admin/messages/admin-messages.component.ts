import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { SmsTemplate, University } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

@Component({
  selector: 'app-admin-messages',
  imports: [
    FormsModule,
    FieldComponent,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TextareaModule,
  ],
  templateUrl: './admin-messages.component.html',
  styleUrl: './admin-messages.component.scss',
})
export class AdminMessagesComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  message = '';
  audience: 'all' | 'campus' | 'expiring' = 'all';
  universityId = '';
  universities: University[] = [];
  templates: SmsTemplate[] = [];
  templateId = '';
  templateName = '';
  templateDescription = '';
  templateMessage = '';
  editingId = '';
  busy = false;

  audiences = [
    { id: 'all' as const, label: 'All sellers with a phone' },
    { id: 'campus' as const, label: 'One campus' },
    { id: 'expiring' as const, label: 'Subscriptions ending in 7 days' },
  ];

  constructor() {
    this.reload();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.reload());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get units() {
    const len = this.message.trim().length;
    if (!len) return 0;
    return Math.ceil(len / 160);
  }

  reload() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminUniversities(token).subscribe({
      next: (response) => {
        this.universities = response.data ?? [];
        this.universityId = this.universities[0]?.documentId ?? '';
      },
    });
    this.api.adminSmsTemplates(token).subscribe({
      next: (response) => (this.templates = response.data ?? []),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load templates.'),
    });
  }

  pickTemplate(id: string | null) {
    this.templateId = id || '';
    if (!id) return;
    const template = this.templates.find((row) => row.documentId === id);
    if (template) this.message = template.message;
  }

  useTemplate(template: SmsTemplate) {
    this.templateId = template.documentId;
    this.message = template.message;
  }

  editTemplate(template: SmsTemplate) {
    this.editingId = template.documentId;
    this.templateName = template.name;
    this.templateDescription = template.description || '';
    this.templateMessage = template.message;
  }

  clearTemplateForm() {
    this.editingId = '';
    this.templateName = '';
    this.templateDescription = '';
    this.templateMessage = '';
  }

  saveTemplate() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api
      .adminSaveSmsTemplate(token, {
        ...(this.editingId ? { documentId: this.editingId } : {}),
        name: this.templateName.trim(),
        description: this.templateDescription.trim(),
        message: this.templateMessage.trim(),
      })
      .subscribe({
        next: (response) => {
          this.busy = false;
          this.notify.ok(response.meta?.hint || 'Template saved.');
          this.clearTemplateForm();
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save template.');
        },
      });
  }

  deleteTemplate(template: SmsTemplate) {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.adminDeleteSmsTemplate(token, template.documentId).subscribe({
      next: () => {
        this.busy = false;
        this.notify.ok(`Deleted ${template.name}.`);
        if (this.templateId === template.documentId) this.templateId = '';
        this.reload();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not delete template.');
      },
    });
  }

  send() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api
      .adminSendCampaign(token, {
        message: this.message.trim(),
        ...(this.templateId ? { templateId: this.templateId } : {}),
        audience: this.audience,
        ...(this.audience === 'campus' ? { universityId: this.universityId } : {}),
      })
      .subscribe({
        next: (response) => {
          this.busy = false;
          this.notify.ok(
            `Campaign sent to ${response.data.recipients} seller(s) via SMS (${response.data.senderId}).`,
          );
          this.message = '';
          this.templateId = '';
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(
            err?.error?.error?.message || 'Could not send SMS. Enable SMS in Settings and set a sender ID.',
          );
        },
      });
  }
}
