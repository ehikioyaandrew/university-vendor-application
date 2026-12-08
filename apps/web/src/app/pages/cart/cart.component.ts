import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { assetUrl } from '../../core/media';
import { Cart, CartLine } from '../../core/models';
import { PosthogService } from '../../core/posthog.service';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-cart',
  imports: [HeaderComponent, SiteFooterComponent, RouterLink, FormsModule, DecimalPipe, ButtonModule],
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.scss',
})
export class CartComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);
  cart: Cart = { items: [], subtotal: 0, count: 0, checkoutFee: 0, total: 0 };
  note = '';
  email = '';
  busy = false;
  /** Card checkout provider from cart meta / ops. */
  preferredPay: 'paystack' | 'squad' = 'squad';

  constructor() {
    const saved = localStorage.getItem('oja.squadEmail') || '';
    if (saved.includes('@') && !saved.toLowerCase().endsWith('@oja.local')) this.email = saved;
    this.reload();
  }

  reload() {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in as a student to use the cart.');
      void this.router.navigate(['/buy'], { queryParams: { next: '/cart' } });
      return;
    }
    this.api.cart(token).subscribe({
      next: (response) => {
        this.cart = response.data;
        const pref = (response.data as Cart & { preferredCheckout?: string })?.preferredCheckout;
        if (pref === 'paystack' || pref === 'squad') this.preferredPay = pref;
      },
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load cart.'),
    });
  }

  get cardPayLabel() {
    return this.preferredPay === 'paystack' ? 'Pay with Paystack' : 'Pay with Squad';
  }

  get cardPayHint() {
    return this.preferredPay === 'paystack'
      ? 'You pay stall prices + Oja fee + Paystack fee. Stalls keep the listed total; Oja and Paystack each take a clear cut.'
      : 'Pay places one order per stall (same stall lines merge). Squad opens now, or pay cash when you collect.';
  }

  thumb(row: CartLine): string | null {
    return assetUrl(row.product?.image);
  }

  initial(row: CartLine): string {
    return (row.product?.name?.trim()?.[0] || '?').toUpperCase();
  }

  stockCap(row: CartLine): number | null {
    const stock = row.product?.stock;
    if (stock == null) return null;
    return Math.max(0, Number(stock));
  }

  canIncrease(row: CartLine) {
    const cap = this.stockCap(row);
    if (cap == null) return true;
    return row.quantity < cap;
  }

  bump(row: CartLine, delta: number) {
    const token = this.session.token();
    const productId = row.product?.documentId;
    if (!token || !productId || this.busy) return;
    const next = Math.max(1, Number(row.quantity) + delta);
    const cap = this.stockCap(row);
    if (cap != null && next > cap) {
      this.notify.warn(`Only ${cap} left for ${row.product?.name || 'this item'}.`);
      return;
    }
    this.busy = true;
    this.api.cartUpsert(token, { product: productId, quantity: next }).subscribe({
      next: (response) => {
        this.busy = false;
        this.cart = response.data;
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not update quantity.');
      },
    });
  }

  remove(id: string) {
    const token = this.session.token();
    if (!token) return;
    this.api.cartRemove(token, id).subscribe({
      next: (response) => (this.cart = response.data),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not remove item.'),
    });
  }

  private squadEmail() {
    const typed = this.email.trim();
    if (typed.includes('@') && !typed.toLowerCase().endsWith('@oja.local')) return typed;
    const saved = localStorage.getItem('oja.squadEmail') || '';
    if (saved.includes('@') && !saved.toLowerCase().endsWith('@oja.local')) return saved.trim();
    const account = String(this.session.user()?.email || '').trim();
    if (account.includes('@') && !account.toLowerCase().endsWith('@oja.local')) return account;
    return '';
  }

  checkout(pay: 'squad' | 'paystack' | 'cash') {
    const token = this.session.token();
    if (!token || this.busy) return;
    const email = this.squadEmail();
    if ((pay === 'squad' || pay === 'paystack') && !email) {
      this.notify.fail(
        pay === 'paystack'
          ? 'Add a real email for the Paystack receipt.'
          : 'Add a real email for the Squad receipt.',
      );
      return;
    }
    if (email) {
      this.email = email;
      localStorage.setItem('oja.squadEmail', email);
    }
    this.busy = true;
    const callbackUrl = `${window.location.origin}/orders`;
    this.api
      .checkoutCart(token, {
        fulfillment: 'pickup',
        note: this.note.trim() || undefined,
        pay,
        ...(pay === 'squad' || pay === 'paystack' ? { email, callbackUrl } : {}),
      })
      .subscribe({
        next: (response) => {
          this.busy = false;
          const checkedOut = this.cart;
          this.cart = { items: [], subtotal: 0, count: 0, checkoutFee: 0, total: 0 };
          const orders = (response.data || []).filter(Boolean);
          this.posthog.capture('cart_checked_out', {
            payment_method: pay,
            order_count: orders.length,
            item_count: checkedOut.count,
            total: checkedOut.total,
          });
          const payments = (response.meta?.payments || []).filter((p) => p?.checkoutUrl);
          if ((pay === 'squad' || pay === 'paystack') && payments[0]?.checkoutUrl) {
            const label = pay === 'paystack' ? 'Paystack' : 'Squad';
            this.notify.ok(
              orders.length > 1
                ? `One ${label} payment for ${orders.length} stalls — each shop gets its share after you pay.`
                : `Opening ${label} — you’ll return here after paying.`,
            );
            window.location.assign(payments[0].checkoutUrl);
            return;
          }
          if (pay === 'squad' || pay === 'paystack') {
            this.notify.ok(
              `${orders.length} order(s) ready — finish ${pay === 'paystack' ? 'Paystack' : 'Squad'} from My orders.`,
            );
          } else {
            this.notify.ok(
              `${orders.length} order(s) placed for cash / transfer at pickup. Track them on My orders.`,
            );
          }
          const payId = orders[0]?.documentId;
          void this.router.navigate(['/orders'], {
            queryParams: payId ? { pay: payId } : {},
            state: { freshOrders: orders },
          });
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Checkout failed.');
        },
      });
  }

  checkoutCard() {
    this.checkout(this.preferredPay);
  }
}
