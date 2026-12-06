import { DatePipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { WaChatMessage, WaChatThread } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-whatsapp',
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, InputTextModule],
  templateUrl: './admin-whatsapp.component.html',
  styleUrl: './admin-whatsapp.component.scss',
})
export class AdminWhatsappComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  @ViewChild('scrollPane') scrollPane?: ElementRef<HTMLElement>;

  threads: WaChatThread[] = [];
  messages: WaChatMessage[] = [];
  active: WaChatThread | null = null;
  draft = '';
  loadingList = false;
  loadingChat = false;
  loadError = '';
  sending = false;
  filter = '';

  constructor() {
    this.loadThreads();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => {
      this.loadThreads(true);
      if (this.active) this.openThread(this.active.waFrom, true);
    });
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get filteredThreads(): WaChatThread[] {
    const q = this.filter.trim().toLowerCase();
    if (!q) return this.threads;
    return this.threads.filter((row) => {
      const hay = `${row.contactName} ${row.waFrom} ${row.preview}`.toLowerCase();
      return hay.includes(q);
    });
  }

  loadThreads(quiet = false) {
    const token = this.session.token();
    if (!token) return;
    if (!quiet) {
      this.loadingList = true;
      this.loadError = '';
    }
    this.api.adminWhatsAppChats(token).subscribe({
      next: (response) => {
        this.threads = response.data || [];
        this.loadingList = false;
        this.loadError = '';
        if (this.active) {
          this.active = this.threads.find((row) => row.waFrom === this.active?.waFrom) || this.active;
        }
      },
      error: (err) => {
        this.loadingList = false;
        const status = err?.status;
        const msg =
          status === 404
            ? 'Chat API not on staging yet — commit & push to deploy, then refresh.'
            : err?.error?.error?.message || 'Could not load WhatsApp chats.';
        this.loadError = msg;
        if (!quiet) this.notify.fail(msg);
      },
    });
  }

  openThread(waFrom: string, quiet = false) {
    const token = this.session.token();
    if (!token) return;
    if (!quiet) this.loadingChat = true;
    this.api.adminWhatsAppChat(token, waFrom).subscribe({
      next: (response) => {
        this.active = response.data.thread;
        this.messages = response.data.messages || [];
        this.loadingChat = false;
        this.deferScroll();
      },
      error: (err) => {
        this.loadingChat = false;
        if (!quiet) this.notify.fail(err?.error?.error?.message || 'Could not open chat.');
      },
    });
  }

  send() {
    const token = this.session.token();
    const waFrom = this.active?.waFrom;
    const message = this.draft.trim();
    if (!token || !waFrom || !message || this.sending) return;
    this.sending = true;
    this.api.adminWhatsAppChatReply(token, waFrom, message).subscribe({
      next: (response) => {
        this.draft = '';
        this.messages = response.data.messages || [];
        this.sending = false;
        this.loadThreads(true);
        this.deferScroll();
      },
      error: (err) => {
        this.sending = false;
        this.notify.fail(err?.error?.error?.message || 'Reply failed.');
      },
    });
  }

  displayName(thread: WaChatThread | null) {
    if (!thread) return '';
    return thread.contactName?.trim() || this.formatPhone(thread.waFrom);
  }

  formatPhone(waFrom: string) {
    const d = String(waFrom || '').replace(/\D/g, '');
    if (d.startsWith('234') && d.length >= 13) {
      return `+${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
    }
    if (d.length > 4) return `+${d}`;
    return d || 'Unknown';
  }

  initials(thread: WaChatThread) {
    const name = thread.contactName?.trim();
    if (name) {
      const parts = name.split(/\s+/).filter(Boolean);
      return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'WA';
    }
    const d = thread.waFrom.replace(/\D/g, '');
    return d.slice(-2) || 'WA';
  }

  private deferScroll() {
    setTimeout(() => this.scrollToBottom(), 0);
  }

  private scrollToBottom() {
    const el = this.scrollPane?.nativeElement;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }
}
