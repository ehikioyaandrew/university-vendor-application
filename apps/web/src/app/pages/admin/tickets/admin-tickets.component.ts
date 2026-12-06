import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AiAgent, AiCrew, SupportTicket } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { AiFaceComponent } from '../../../ui/ai-face/ai-face.component';
import { AdminShellStore } from '../shell/admin-shell.store';

@Component({
  selector: 'app-admin-tickets',
  imports: [DatePipe, ButtonModule, CardModule, TagModule, AiFaceComponent],
  templateUrl: './admin-tickets.component.html',
  styleUrl: './admin-tickets.component.scss',
})
export class AdminTicketsComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);
  private readonly shell = inject(AdminShellStore);

  crew: AiCrew | null = null;
  tickets: SupportTicket[] = [];
  decidingId = '';

  constructor() {
    this.load();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.load());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get agents(): AiAgent[] {
    return this.crew?.agents ?? [];
  }

  get awaiting() {
    return this.crew?.awaitingApproval ?? this.tickets.filter((row) => row.status === 'awaiting_approval');
  }

  get praise() {
    return this.crew?.praise ?? this.tickets.filter((row) => row.category === 'praise');
  }

  get improvements() {
    return (
      this.crew?.improvements ??
      this.tickets.filter(
        (row) =>
          (row.category === 'improvement' || row.category === 'idea' || row.category === 'ux') &&
          row.status === 'approved',
      )
    );
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminAiCrew(token).subscribe({
      next: (response) => {
        this.crew = response.data;
        this.tickets = response.data.tickets ?? [];
        this.shell.openTickets = response.data.awaitingApproval?.length ?? 0;
      },
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load tickets.'),
    });
  }

  agentFor(id: string) {
    return this.agents.find((row) => row.id === id);
  }

  statusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    if (status === 'done' || status === 'approved') return 'success';
    if (status === 'needs_confirm' || status === 'awaiting_approval' || status === 'triaged') return 'warn';
    if (status === 'escalated' || status === 'rejected' || status === 'failed') return 'danger';
    if (status === 'running' || status === 'open') return 'info';
    return 'secondary';
  }

  decide(ticket: SupportTicket, decision: 'approve' | 'reject' | 'done') {
    const token = this.session.token();
    if (!token) return;
    this.decidingId = ticket.documentId;
    this.api.adminDecideTicket(token, ticket.documentId, decision).subscribe({
      next: () => {
        this.decidingId = '';
        this.notify.ok(
          decision === 'approve'
            ? `${ticket.code} approved — Remi/Segun implement jobs queued (webhook if configured); merge still deploys staging.`
            : decision === 'reject'
              ? `${ticket.code} rejected — staff must not work it.`
              : `${ticket.code} closed.`,
        );
        this.load();
      },
      error: (err) => {
        this.decidingId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not save your decision.');
      },
    });
  }
}
