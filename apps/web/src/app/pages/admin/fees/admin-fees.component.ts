import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { ToolbarModule } from 'primeng/toolbar';
import { ApiService } from '../../../core/api.service';
import { FeeLedger, SalesRange } from '../../../core/models';
import { SessionService } from '../../../core/session.service';

@Component({
  selector: 'app-admin-fees',
  imports: [
    FormsModule,
    DecimalPipe,
    DatePipe,
    ButtonModule,
    CardModule,
    MessageModule,
    SelectButtonModule,
    TableModule,
    ToolbarModule,
  ],
  templateUrl: './admin-fees.component.html',
  styleUrl: './admin-fees.component.scss',
})
export class AdminFeesComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  ledger: FeeLedger | null = null;
  range: SalesRange = 'day';
  error = '';

  ranges = [
    { id: 'day' as const, label: 'Today' },
    { id: 'week' as const, label: 'This week' },
    { id: 'month' as const, label: 'This month' },
  ];

  constructor() {
    this.load();
  }

  setRange(range: SalesRange) {
    this.range = range;
    this.load();
  }

  load() {
    const token = this.session.token();
    if (!token) return;
    this.error = '';
    this.api.adminFeeLedger(token, this.range).subscribe({
      next: (response) => (this.ledger = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load fee ledger.'),
    });
  }
}
