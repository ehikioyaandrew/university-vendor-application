import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { productPhoto } from '../../core/media';
import { Address, Cart, CartLine, paidCallbackUrl } from '../../core/models';
import { isRealPayEmail, readPayEmail, savePayEmail } from '../../core/pay-email';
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
  addresses: Address[] = [];
  fulfillment: 'pickup' | 'delivery' = 'pickup';
  addressId = '';
  note = '';
  email = '';
  newLabel = '';
  newLine = '';
  newPhone = '';
  busy = false;

  constructor() {
    const saved = readPayEmail();
    if (isRealPayEmail(saved)) this.email = saved;
    this.reload();
    this.loadAddresses();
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
      },
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load cart.'),
    });
  }

  loadAddresses() {
    const token = this.session.token();
    if (!token) return;
    this.api.myAddresses(token).subscribe({
      next: (response) => {
        this.addresses = response.data || [];
        if (!this.addressId && this.addresses[0]?.documentId) {
          this.addressId = this.addresses[0].documentId;
        }
      },
      error: () => {
        this.addresses = [];
      },
    });
  }

  get cardPayLabel() {
    return 'Pay with Paystack';
  }

  /** One student-facing fee (Oja keep + Paystack gateway), not two confusing lines. */
  get campusFee() {
    const combined = Number(this.cart.checkoutFee || 0);
    if (combined > 0) return combined;
    return Math.max(0, Number(this.cart.ojaFee || 0) + Number(this.cart.paystackFee || 0));
  }

  get deliveryFee() {
    return Number(this.cart.deliveryFeeNaira || 300);
  }

  get deliveryMin() {
    return Number(this.cart.deliveryMinCartNaira || 1500);
  }

  get deliveryUnlocked() {
    return Number(this.cart.subtotal || 0) >= this.deliveryMin;
  }

  get payTotal() {
    const base = Number(this.cart.total ?? this.cart.subtotal ?? 0);
    if (this.fulfillment === 'delivery') return base + this.deliveryFee;
    return base;
  }

  get cardPayHint() {
    if (this.fulfillment === 'delivery') {
      return 'Campus delivery adds a runner fee. Stalls keep listed prices. Pay creates one order per stall.';
    }
    return 'One campus fee covers card checkout — stalls keep listed prices. Pay creates one order per stall. Or pay cash when you collect.';
  }

  thumb(row: CartLine): string | null {
    return productPhoto(row.product);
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

  saveAddress() {
    const token = this.session.token();
    if (!token || this.busy) return;
    if (!this.newLabel.trim() || !this.newLine.trim() || !this.newPhone.trim()) {
      this.notify.fail('Label, address line, and phone are required.');
      return;
    }
    this.busy = true;
    this.api
      .saveAddress(token, {
        label: this.newLabel.trim(),
        line: this.newLine.trim(),
        phone: this.newPhone.trim(),
      })
      .subscribe({
        next: (response) => {
          this.busy = false;
          this.newLabel = '';
          this.newLine = '';
          this.newPhone = '';
          this.addressId = response.data.documentId;
          this.loadAddresses();
          this.notify.ok('Address saved.');
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save address.');
        },
      });
  }

  private payEmail() {
    const typed = this.email.trim();
    if (isRealPayEmail(typed)) return typed;
    const saved = readPayEmail();
    if (isRealPayEmail(saved)) return saved.trim();
    const account = String(this.session.user()?.email || '').trim();
    if (isRealPayEmail(account)) return account;
    return '';
  }

  checkout(pay: 'paystack' | 'cash') {
    const token = this.session.token();
    if (!token || this.busy) return;
    if (this.fulfillment === 'delivery') {
      if (!this.addressId) {
        this.notify.fail('Choose a delivery address.');
        return;
      }
      if (!this.deliveryUnlocked) {
        this.notify.fail(`Add items to reach ₦${this.deliveryMin} for campus delivery.`);
        return;
      }
    }
    const email = this.payEmail();
    if (pay === 'paystack' && !email) {
      this.notify.fail('Add a real email for the Paystack receipt.');
      return;
    }
    if (email) {
      this.email = email;
      savePayEmail(email);
    }
    this.busy = true;
    const callbackUrl = paidCallbackUrl();
    this.api
      .checkoutCart(token, {
        fulfillment: this.fulfillment,
        address: this.fulfillment === 'delivery' ? this.addressId : undefined,
        note: this.note.trim() || undefined,
        pay,
        ...(pay === 'paystack' ? { email, callbackUrl } : {}),
      })
      .subscribe({
        next: (response) => {
          this.busy = false;
          const checkedOut = this.cart;
          this.cart = { items: [], subtotal: 0, count: 0, checkoutFee: 0, total: 0 };
          const orders = (response.data || []).filter(Boolean);
          this.posthog.capture('cart_checked_out', {
            payment_method: pay,
            fulfillment: this.fulfillment,
            order_count: orders.length,
            item_count: checkedOut.count,
            total: checkedOut.total,
          });
          const payments = (response.meta?.payments || []).filter((p) => p?.checkoutUrl);
          if (pay === 'paystack' && payments[0]?.checkoutUrl) {
            this.notify.ok(
              orders.length > 1
                ? `One Paystack payment for ${orders.length} stalls — each shop gets its share after you pay.`
                : 'Opening Paystack — you’ll return here after paying.',
            );
            window.location.assign(payments[0].checkoutUrl);
            return;
          }
          if (pay === 'paystack') {
            this.notify.ok(`${orders.length} order(s) ready — finish Paystack from My orders.`);
          } else {
            this.notify.ok(
              this.fulfillment === 'delivery'
                ? `${orders.length} order(s) placed for cash on delivery. Track them on My orders.`
                : `${orders.length} order(s) placed for cash / transfer at pickup. Track them on My orders.`,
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
    this.checkout('paystack');
  }
}
