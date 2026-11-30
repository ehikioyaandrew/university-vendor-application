import { Injectable, inject } from '@angular/core';
import { MessageService } from 'primeng/api';

@Injectable({ providedIn: 'root' })
export class NotifyService {
  private readonly messages = inject(MessageService);

  ok(detail: string, summary = 'Done') {
    this.messages.add({ severity: 'success', summary, detail, life: 4200 });
  }

  fail(detail: string, summary = 'Could not finish') {
    this.messages.add({ severity: 'error', summary, detail, life: 6500 });
  }

  info(detail: string, summary = 'Heads up') {
    this.messages.add({ severity: 'info', summary, detail, life: 5000 });
  }

  warn(detail: string, summary = 'Check this') {
    this.messages.add({ severity: 'warn', summary, detail, life: 5500 });
  }
}
