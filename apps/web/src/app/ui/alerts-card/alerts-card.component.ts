import { Component, Input, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { NotifyService } from '../../core/notify.service';
import { PushService } from '../../core/push.service';
import { SessionService } from '../../core/session.service';

/**
 * `prompt` nudges once and hides after "Not now" or once alerts are on.
 * `settings` always shows the device's alert state (account / stall notifications).
 */
@Component({
  selector: 'app-alerts-card',
  imports: [ButtonModule],
  templateUrl: './alerts-card.component.html',
  styleUrl: './alerts-card.component.scss',
})
export class AlertsCardComponent {
  readonly push = inject(PushService);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);

  @Input() variant: 'prompt' | 'settings' = 'prompt';
  @Input() set audience(value: 'buyer' | 'stall') {
    this.who.set(value);
  }

  private readonly who = signal<'buyer' | 'stall'>('buyer');
  readonly testing = signal(false);

  readonly pitch = computed(() =>
    this.who() === 'stall'
      ? 'Get a ping the moment a paid order or buyer message lands, even with Oja closed.'
      : 'Get a ping when your order is paid, ready, or on its way, even with Oja closed.',
  );

  /** In a browser tab while this browser already has the Oja app installed. */
  get installedElsewhere() {
    return this.push.installed() && !this.push.isStandalone();
  }

  get visible() {
    if (!this.session.token()) return false;
    if (this.variant === 'settings') return true;
    if (this.push.dismissed()) return false;
    const state = this.push.state();
    return state === 'off' || state === 'ios-install' || (state === 'on' && this.push.canInstall());
  }

  async enable() {
    const problem = await this.push.enable();
    if (problem) this.notify.warn(problem, 'Alerts');
    else this.notify.ok('You will get order alerts on this device.', 'Alerts on');
  }

  async disable() {
    await this.push.disable();
    this.notify.info('Order alerts are off on this device.', 'Alerts off');
  }

  async test() {
    this.testing.set(true);
    try {
      await this.push.sendTest();
      this.notify.ok('Test alert sent. It should pop up in a few seconds.', 'Sent');
    } catch {
      this.notify.fail('Could not send a test alert.');
    } finally {
      this.testing.set(false);
    }
  }
}
