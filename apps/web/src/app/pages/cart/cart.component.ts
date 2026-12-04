import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { assetUrl } from '../../core/media';
import { Cart, CartLine } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-cart',
  imports: [HeaderComponent, SiteFooterComponent, RouterLink, FormsModule, DecimalPipe, ButtonModule],
  templateUrl: './cart.component.html'
})
export class CartComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  cart: Cart = { items: [], subtotal: 0, count: 0, checkoutFee: 0, total: 0 };
  note = '';
  busy = false;

  constructor() {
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
      next: (response) => (this.cart = response.data),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load cart.'),
    });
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

  checkout() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.api.checkoutCart(token, { fulfillment: 'pickup', note: this.note.trim() || undefined }).subscribe({
      next: (response) => {
        this.busy = false;
        this.cart = { items: [], subtotal: 0, count: 0, checkoutFee: 0, total: 0 };
        this.notify.ok(
          `${response.data.length} order(s) placed. Pay with Squad from My orders — a small checkout fee may apply so the stall keeps the item price.`,
        );
        this.router.navigateByUrl('/orders');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Checkout failed.');
      },
    });
  }
}
