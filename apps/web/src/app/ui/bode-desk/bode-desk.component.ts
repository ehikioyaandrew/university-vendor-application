import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { SessionService } from '../../core/session.service';
import { AiFaceComponent } from '../ai-face/ai-face.component';

type Turn = { role: 'you' | 'bode'; text: string };

@Component({
  selector: 'app-bode-desk',
  imports: [FormsModule, AiFaceComponent],
  templateUrl: './bode-desk.component.html',
  styleUrl: './bode-desk.component.scss',
})
export class BodeDeskComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  open = false;
  busy = false;
  draft = '';
  turns: Turn[] = [
    {
      role: 'bode',
      text: 'I’m Bode — campus desk. Pickup codes, fees, delivery, or a stuck order — ask me. Money quotes go to finance staff.',
    },
  ];

  toggle() {
    this.open = !this.open;
  }

  ask() {
    const message = this.draft.trim();
    if (!message || this.busy) return;
    this.turns = [...this.turns, { role: 'you', text: message }];
    this.draft = '';
    this.busy = true;
    this.api.askBode(message, this.session.token()).subscribe({
      next: (res) => {
        this.busy = false;
        const reply = res.data?.reply || 'I’m still thinking — try once more.';
        this.turns = [...this.turns, { role: 'bode', text: reply }];
      },
      error: () => {
        this.busy = false;
        this.turns = [
          ...this.turns,
          {
            role: 'bode',
            text: 'Desk is busy right now. Check My orders, or try again in a minute.',
          },
        ];
      },
    });
  }
}
