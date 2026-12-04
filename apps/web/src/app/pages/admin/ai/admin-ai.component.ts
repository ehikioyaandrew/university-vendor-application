import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { AiAgent, AiCrew, AiJob } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { AiFaceComponent } from '../../../ui/ai-face/ai-face.component';

@Component({
  selector: 'app-admin-ai',
  imports: [DatePipe, RouterLink, ButtonModule, CardModule, TagModule, AiFaceComponent],
  templateUrl: './admin-ai.component.html',
  styleUrl: './admin-ai.component.scss',
})
export class AdminAiComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  crew: AiCrew | null = null;
  jobs: AiJob[] = [];
  busy = false;
  runningId = '';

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

  get awaitingCount() {
    return this.crew?.awaitingApproval?.length ?? 0;
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminAiCrew(token).subscribe({
      next: (response) => {
        this.crew = response.data;
        this.jobs = response.data.recentJobs ?? [];
      },
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load AI crew.'),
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

  /** Ada rebuilds landing stalls + hero from top-selling stall photos already on Oja. */
  curateHomepage() {
    const token = this.session.token();
    if (!token) return;
    this.runningId = 'ada';
    this.api
      .adminAiRun(token, {
        jobType: 'homepage_curate',
        message: 'Curate landing stalls, reviews, and hero carousel from top sellers',
      })
      .subscribe({
        next: (response) => {
          this.runningId = '';
          this.notify.ok(response.data?.summary || 'Ada refreshed the homepage shelf and hero.');
          this.load();
        },
        error: (err) => {
          this.runningId = '';
          this.notify.fail(err?.error?.error?.message || 'Ada could not curate the homepage.');
        },
      });
  }
}
