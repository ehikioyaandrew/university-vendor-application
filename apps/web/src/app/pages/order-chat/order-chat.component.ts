import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';

type ChatMsg = {
  documentId: string;
  body: string;
  senderRole: string;
  createdAt: string;
};

@Component({
  selector: 'app-order-chat',
  imports: [HeaderComponent, RouterLink, FormsModule, DatePipe, ButtonModule],
  templateUrl: './order-chat.component.html',
  styleUrl: './order-chat.component.scss',
})
export class OrderChatComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);
  private readonly realtime = inject(RealtimeService);

  orderId = '';
  messages: ChatMsg[] = [];
  draft = '';
  busy = false;
  loading = true;
  meRole: 'buyer' | 'seller' = 'buyer';

  constructor() {
    this.orderId = this.route.snapshot.paramMap.get('id') || '';
    this.meRole = this.session.isSeller() ? 'seller' : 'buyer';
    this.reload();

    if (this.session.token()) {
      this.realtime.connect();
      const off = this.realtime.onOrderPulse(() => this.reload());
      inject(DestroyRef).onDestroy(() => {
        off();
        this.realtime.release();
      });
    }
  }

  reload() {
    const token = this.session.token();
    if (!token || !this.orderId) {
      this.loading = false;
      return;
    }
    this.api.orderMessages(token, this.orderId).subscribe({
      next: (res) => {
        this.messages = (res.data || []) as ChatMsg[];
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.notify.fail(err?.error?.error?.message || 'Could not load chat.');
      },
    });
  }

  send() {
    const token = this.session.token();
    const body = this.draft.trim();
    if (!token || !body || this.busy) return;
    this.busy = true;
    this.api.postOrderMessage(token, this.orderId, body).subscribe({
      next: (res) => {
        this.busy = false;
        this.draft = '';
        if (res.data) {
          const hit = this.messages.some((m) => m.documentId === res.data.documentId);
          if (!hit) this.messages = [...this.messages, res.data as ChatMsg];
        }
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not send.');
      },
    });
  }

  mine(msg: ChatMsg) {
    return msg.senderRole === this.meRole;
  }
}
