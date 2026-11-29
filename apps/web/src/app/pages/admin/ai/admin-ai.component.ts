import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { AiAgent, AiCrew, AiJob, SupportTicket } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { AiFaceComponent } from '../../../ui/ai-face/ai-face.component';

@Component({
  selector: 'app-admin-ai',
  imports: [DatePipe, ButtonModule, CardModule, MessageModule, TagModule, AiFaceComponent],
  templateUrl: './admin-ai.component.html',
  styleUrl: './admin-ai.component.scss',
})
export class AdminAiComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);

  crew: AiCrew | null = null;
  jobs: AiJob[] = [];
  tickets: SupportTicket[] = [];
  busy = false;
  runningId = '';
  decidingId = '';
  error = '';
  note = '';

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

  get pawpaw() {
    return this.agents.find((row) => row.id === 'pawpaw') || null;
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
          row.status !== 'done' &&
          row.status !== 'rejected',
      )
    );
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.error = '';
    this.api.adminAiCrew(token).subscribe({
      next: (response) => {
        this.crew = response.data;
        this.jobs = response.data.recentJobs ?? [];
        this.tickets = response.data.tickets ?? [];
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load AI crew.'),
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
        this.note =
          decision === 'approve'
            ? `${ticket.code} approved — implement when you ask (no auto-deploy).`
            : decision === 'reject'
              ? `${ticket.code} rejected.`
              : `${ticket.code} closed.`;
        this.load();
      },
      error: (err) => {
        this.decidingId = '';
        this.error = err?.error?.error?.message || 'Could not save your decision.';
      },
    });
  }

  /** Ada rebuilds landing stalls + hero from top-selling stall photos already on Oja. */
  curateHomepage() {
    const token = this.session.token();
    if (!token) return;
    this.runningId = 'ada';
    this.error = '';
    this.note = '';
    this.api
      .adminAiRun(token, {
        jobType: 'homepage_curate',
        message: 'Curate landing stalls, reviews, and hero carousel from top sellers',
      })
      .subscribe({
        next: (response) => {
          this.runningId = '';
          this.note = response.data?.summary || 'Ada refreshed the homepage shelf and hero.';
          this.load();
        },
        error: (err) => {
          this.runningId = '';
          this.error = err?.error?.error?.message || 'Ada could not curate the homepage.';
        },
      });
  }
}
