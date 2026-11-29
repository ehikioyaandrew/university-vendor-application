import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ApiService } from '../../core/api.service';
import { Cart } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';

@Component({
  selector: 'app-cart',
  imports: [HeaderComponent, SiteFooterComponent, RouterLink, FormsModule, DecimalPipe, ButtonModule, MessageModule],
  templateUrl: './cart.component.html'
})
export class CartComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  cart: Cart = { items: [], subtotal: 0, count: 0 };
  note = '';
  error = '';
  ok = '';
  busy = false;

  constructor() {
    this.reload();
  }

  reload() {
    const token = this.session.token();
    if (!token) {
      this.error = 'Sign in as a buyer to use the cart.';
      return;
    }
    this.api.cart(token).subscribe({
      next: (response) => (this.cart = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load cart.'),
    });
  }

  remove(id: string) {
    const token = this.session.token();
    if (!token) return;
    this.api.cartRemove(token, id).subscribe({
      next: (response) => (this.cart = response.data),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not remove item.'),
    });
  }

  checkout() {
    const token = this.session.token();
    if (!token) return;
    this.busy = true;
    this.error = '';
    this.ok = '';
    this.api.checkoutCart(token, { fulfillment: 'pickup', note: this.note.trim() || undefined }).subscribe({
      next: (response) => {
        this.busy = false;
        this.cart = { items: [], subtotal: 0, count: 0 };
        this.ok = `${response.data.length} order(s) placed. Pay with Squad from My orders or at the stall.`;
        this.router.navigateByUrl('/orders');
      },
      error: (err) => {
        this.busy = false;
        this.error = err?.error?.error?.message || 'Checkout failed.';
      },
    });
  }
}
