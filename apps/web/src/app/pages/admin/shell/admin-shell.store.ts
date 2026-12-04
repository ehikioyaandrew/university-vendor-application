import { Injectable, inject } from '@angular/core';
import { ApiService } from '../../../core/api.service';
import { SessionService } from '../../../core/session.service';

@Injectable({ providedIn: 'root' })
export class AdminShellStore {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  unreadNotifications = 0;
  openTickets = 0;

  refreshBadges() {
    const token = this.session.token();
    if (!token) {
      this.unreadNotifications = 0;
      this.openTickets = 0;
      return;
    }

    this.api.adminNotifications(token).subscribe({
      next: (response) => {
        this.unreadNotifications =
          response.meta?.unread ??
          (response.data ?? []).filter((row) => !row.adminReadAt).length;
      },
      error: () => {
        this.unreadNotifications = 0;
      },
    });

    this.api.adminAiCrew(token).subscribe({
      next: (response) => {
        this.openTickets = response.data?.awaitingApproval?.length ?? 0;
      },
      error: () => {
        this.openTickets = 0;
      },
    });
  }
}
