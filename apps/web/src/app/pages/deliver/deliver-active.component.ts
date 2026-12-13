import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Order } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-deliver-active',
  imports: [HeaderComponent, SiteFooterComponent, RouterLink, DecimalPipe],
  templateUrl: './deliver-active.component.html',
  styleUrl: './deliver-active.component.scss',
})
export class DeliverActiveComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotifyService);
  private readonly realtime = inject(RealtimeService);

  order: Order | null = null;
  loading = true;

  get fee() {
    return Math.max(0, Number(this.order?.deliveryFee || 400));
  }

  get pickedUp() {
    const s = this.order?.fulfillmentStatus;
    return s === 'out_for_delivery' || s === 'delivered' || this.order?.status === 'collected';
  }

  get done() {
    return (
      this.order?.fulfillmentStatus === 'delivered' || this.order?.status === 'collected'
    );
  }

  constructor() {
    const token = this.session.token();
    if (!token) {
      void this.router.navigate(['/buy'], { queryParams: { next: '/deliver' } });
      return;
    }
    this.load();
    this.realtime.connect();
    const off = this.realtime.onOrderPulse((payload) => {
      const id = (payload as { order?: Order })?.order?.documentId;
      if (id && id === this.route.snapshot.paramMap.get('id')) this.load(true);
    });
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  load(quiet = false) {
    const token = this.session.token();
    const id = this.route.snapshot.paramMap.get('id');
    if (!token || !id) return;
    if (!quiet) this.loading = true;
    this.api.getOrder(token, id).subscribe({
      next: (res) => {
        this.order = res.data;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        if (!quiet) {
          this.notify.fail(err?.error?.error?.message || 'Could not load this run.');
          void this.router.navigateByUrl('/deliver');
        }
      },
    });
  }

  routeLine() {
    const o = this.order;
    if (!o) return '';
    const stall = o.shop?.name || 'Stall';
    const drop = o.address?.label || o.address?.line || 'Buyer';
    return `${stall} → ${drop}`;
  }

  buyerLine() {
    const o = this.order;
    if (!o) return '';
    const name = o.buyerName || 'Buyer';
    const spot = o.address?.line || o.address?.label || '';
    return spot ? `Buyer: ${name} · ${spot}` : `Buyer: ${name}`;
  }
}
