import { Component, DestroyRef, EventEmitter, Input, Output, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';

@Component({
  selector: 'app-countdown',
  templateUrl: './countdown.component.html',
  styleUrl: './countdown.component.scss',
})
export class CountdownComponent {
  private readonly destroyRef = inject(DestroyRef);

  @Input() opensAt = '';
  @Input() startedAt = '';
  @Input() shopName = '';
  @Input() audience: 'owner' | 'campus' = 'campus';
  @Input() compact = false;
  @Output() opened = new EventEmitter<void>();

  now = Date.now();
  private fired = false;
  readonly steps = ['Your page', 'Campus shelf', 'Receipts', 'Payments'];

  constructor() {
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.now = Date.now();
        if (this.remainingMs === 0 && !this.fired) {
          this.fired = true;
          this.opened.emit();
        }
      });
  }

  get remainingMs() {
    if (!this.opensAt) return 0;
    return Math.max(0, new Date(this.opensAt).getTime() - this.now);
  }

  get live() {
    return !!this.opensAt && this.remainingMs === 0;
  }

  get days() {
    return Math.floor(this.remainingMs / 86_400_000);
  }

  get hours() {
    return Math.floor((this.remainingMs % 86_400_000) / 3_600_000);
  }

  get minutes() {
    return Math.floor((this.remainingMs % 3_600_000) / 60_000);
  }

  get seconds() {
    return Math.floor((this.remainingMs % 60_000) / 1000);
  }

  get progress() {
    const end = new Date(this.opensAt).getTime();
    const start = this.startedAt ? new Date(this.startedAt).getTime() : end - 86_400_000;
    const span = Math.max(1, end - start);
    return Math.min(1, Math.max(0, (this.now - start) / span));
  }

  pad(value: number) {
    return String(value).padStart(2, '0');
  }

  stepState(index: number) {
    if (this.live || this.progress >= (index + 1) / this.steps.length) return 'done';
    if (this.progress >= index / this.steps.length) return 'now';
    return 'wait';
  }
}
