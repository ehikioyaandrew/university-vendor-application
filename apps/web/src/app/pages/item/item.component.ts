import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Order, Product } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { PhotoComponent } from '../../shell/photo/photo.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-item',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    FormsModule,
    DecimalPipe,
    PhotoComponent,
    CountdownComponent,
    FieldComponent,
    ButtonModule,
    InputTextModule,
    PasswordModule,
  ],
  templateUrl: './item.component.html'
})
export class ItemComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);
  item: Product | null = null;
  order: Order | null = null;

  name = '';
  accountEmail = '';
  phone = '';
  password = '';
  email = '';
  note = '';
  quantity = 1;
  busy = false;

  get opening() {
    return !!this.item?.shop && !shopIsOpen(this.item.shop);
  }

  get soldOut() {
    if (!this.item) return false;
    if (this.item.stock != null) return Number(this.item.stock) <= 0;
    return !!this.item.soldOut;
  }

  get canBuy() {
    return !!this.item && !this.opening && !this.soldOut;
  }

  get signedIn() {
    return !!this.session.token();
  }

  get buyerLabel() {
    const user = this.session.user();
    return user?.displayName || user?.username || user?.phone || 'student';
  }

  get stockLeft() {
    if (this.item?.stock == null) return null;
    return Math.max(0, Number(this.item.stock));
  }

  get canBumpUp() {
    const left = this.stockLeft;
    if (left == null) return true;
    return this.quantity < left;
  }

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.api.product(id).subscribe({
      next: (response) => (this.item = response.data),
    });
  }

  bumpQty(delta: number) {
    const next = Math.max(1, this.quantity + delta);
    const left = this.stockLeft;
    if (left != null && next > left) {
      this.notify.warn(`Only ${left} left.`);
      return;
    }
    this.quantity = next;
  }

  private withBuyer(then: (token: string) => void) {
    const existing = this.session.token();
    if (existing) {
      then(existing);
      return;
    }

    const name = this.name.trim();
    const accountEmail = this.accountEmail.trim();
    const phone = this.phone.trim();
    const password = this.password;
    if (!name || !accountEmail || !phone || !password) {
      this.notify.fail('Name, email, phone, and password are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail)) {
      this.notify.fail('Add a real email address.');
      return;
    }
    this.busy = true;
    this.api.registerBuyer({ phone, password, name, email: accountEmail }).subscribe({
      next: (auth) => {
        this.session.save(auth.jwt, auth.user);
        then(auth.jwt);
      },
      error: () => {
        this.api.loginBuyer({ phone, password }).subscribe({
          next: (auth) => {
            this.session.save(auth.jwt, auth.user);
            then(auth.jwt);
          },
          error: () => {
            this.busy = false;
            this.notify.fail('Could not sign you in. Check phone/password, or register with a new email.');
          },
        });
      },
    });
  }

  addToCart() {
    if (!this.item || !this.canBuy) return;
    this.withBuyer((token) => {
      this.busy = true;
      this.api.cartUpsert(token, { product: this.item!.documentId, quantity: this.quantity }).subscribe({
        next: () => {
          this.busy = false;
          this.notify.ok(`Added ${this.quantity} to cart.`);
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not add to cart.');
        },
      });
    });
  }

  orderPickup() {
    if (!this.item || !this.canBuy) return;
    this.withBuyer((token) => {
      this.busy = true;
      this.api
        .placeOrder(token, {
          product: this.item!.documentId,
          quantity: this.quantity,
          fulfillment: 'pickup',
          ...(this.note.trim() ? { note: this.note.trim() } : {}),
        })
        .subscribe({
          next: (response) => {
            this.order = response.data;
            const email = this.email.trim();
            if (!email) {
              this.busy = false;
              this.notify.ok('Order placed — pay from My orders or at the stall.');
              return;
            }
            this.api.payWithSquad(token, response.data.documentId, { email }).subscribe({
              next: (paid) => {
                this.busy = false;
                this.order = paid.data;
                this.notify.ok('Order placed. Opening Squad checkout…');
                const url = paid.meta?.checkoutUrl || paid.data?.squadCheckoutUrl;
                if (url) window.open(url, '_blank', 'noopener');
              },
              error: (err) => {
                this.busy = false;
                this.notify.warn(
                  err?.error?.error?.message ||
                    'Order placed, but Squad checkout failed — settle at the stall.',
                );
              },
            });
          },
          error: (err) => {
            this.busy = false;
            this.notify.fail(err?.error?.error?.message || 'Could not place that order.');
          },
        });
    });
  }

  payAgain() {
    const token = this.session.token();
    if (!token || !this.order) return;
    const email = this.email.trim() || this.order.buyerEmail || '';
    if (!email) {
      this.notify.fail('Add an email to open Squad checkout.');
      return;
    }
    this.busy = true;
    this.api.payWithSquad(token, this.order.documentId, { email }).subscribe({
      next: (paid) => {
        this.busy = false;
        this.order = paid.data;
        const url = paid.meta?.checkoutUrl || paid.data?.squadCheckoutUrl;
        if (url) window.open(url, '_blank', 'noopener');
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not open Squad.');
      },
    });
  }
}
