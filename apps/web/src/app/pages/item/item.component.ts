import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { MediaAsset, assetUrl } from '../../core/media';
import { Order, Product, Review } from '../../core/models';
import { SavedService } from '../../core/saved.service';
import { SessionService } from '../../core/session.service';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { FieldComponent } from '../../ui/field/field.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

type PdpTab = 'about' | 'details' | 'reviews';

@Component({
  selector: 'app-item',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    FormsModule,
    DecimalPipe,
    CountdownComponent,
    FieldComponent,
    ProductCardComponent,
    ButtonModule,
    InputTextModule,
    PasswordModule,
  ],
  templateUrl: './item.component.html',
  styleUrl: './item.component.scss',
})
export class ItemComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);
  private readonly savedStore = inject(SavedService);

  item: Product | null = null;
  order: Order | null = null;
  reviews: Review[] = [];
  gallery: MediaAsset[] = [];
  activeImage = 0;
  zoomed = false;
  zoomX = '50%';
  zoomY = '50%';
  tab: PdpTab = 'about';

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

  get activeSrc() {
    return assetUrl(this.gallery[this.activeImage] || this.item?.image);
  }

  get saleOff() {
    const price = Number(this.item?.price || 0);
    const compare = Number(this.item?.compareAtPrice || 0);
    if (!compare || compare <= price) return 0;
    return Math.round(((compare - price) / compare) * 100);
  }

  get related() {
    return this.item?.related ?? [];
  }

  get rating() {
    return this.item?.rating || null;
  }

  get saved() {
    return !!this.item && this.savedStore.has(this.item.documentId);
  }

  get starLabel() {
    const avg = this.rating?.average ?? 0;
    const full = Math.round(avg);
    return '★'.repeat(Math.max(0, Math.min(5, full))) + '☆'.repeat(Math.max(0, 5 - full));
  }

  constructor() {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (!id) return;
      this.resetView();
      this.api.product(id).subscribe({
        next: (response) => {
          this.item = response.data;
          this.gallery = this.buildGallery(response.data);
          if (response.data.shop?.documentId) {
            this.api.reviews(response.data.shop.documentId).subscribe({
              next: (rows) => (this.reviews = rows.data ?? []),
              error: () => (this.reviews = []),
            });
          }
        },
        error: () => this.notify.fail('Could not load this item.'),
      });
    });
  }

  private resetView() {
    this.item = null;
    this.order = null;
    this.reviews = [];
    this.gallery = [];
    this.activeImage = 0;
    this.zoomed = false;
    this.tab = 'about';
    this.quantity = 1;
  }

  private buildGallery(product: Product): MediaAsset[] {
    const rows: MediaAsset[] = [];
    if (product.image?.url) rows.push(product.image);
    for (const shot of product.gallery || []) {
      if (!shot?.url) continue;
      if (rows.some((row) => row.url === shot.url || row.id === shot.id)) continue;
      rows.push(shot);
    }
    return rows;
  }

  thumbUrl(file: MediaAsset) {
    return assetUrl(file);
  }

  pickImage(index: number) {
    this.activeImage = index;
    this.zoomed = false;
  }

  startZoom(event: MouseEvent) {
    if (!this.activeSrc) return;
    this.zoomed = true;
    this.moveZoom(event);
  }

  endZoom() {
    this.zoomed = false;
  }

  moveZoom(event: MouseEvent) {
    if (!this.zoomed) return;
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    this.zoomX = `${((event.clientX - rect.left) / rect.width) * 100}%`;
    this.zoomY = `${((event.clientY - rect.top) / rect.height) * 100}%`;
  }

  setTab(tab: PdpTab) {
    this.tab = tab;
  }

  toggleSaved() {
    if (!this.item) return;
    const on = this.savedStore.toggle(this.item.documentId);
    this.notify.ok(on ? 'Saved for later.' : 'Removed from saved.');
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
            const productId = this.item!.documentId;
            // Clear matching cart line even if API deploy is behind (avoids double order).
            this.api.cart(token).subscribe({
              next: (cart) => {
                const hit = (cart.data?.items || []).find((row) => row.product?.documentId === productId);
                if (hit?.documentId) this.api.cartRemove(token, hit.documentId).subscribe({ error: () => undefined });
              },
              error: () => undefined,
            });
            const email = this.email.trim();
            const goOrders = () =>
              void this.router.navigate(['/orders'], {
                queryParams: { pay: response.data.documentId },
              });
            if (!email) {
              this.busy = false;
              this.notify.ok('Order placed — finish with Squad on My orders, or pay at the stall.');
              goOrders();
              return;
            }
            this.api.payWithSquad(token, response.data.documentId, { email }).subscribe({
              next: (paid) => {
                this.busy = false;
                this.order = paid.data;
                this.notify.ok('Order placed. Opening Squad checkout…');
                const url = paid.meta?.checkoutUrl || paid.data?.squadCheckoutUrl;
                if (url) window.open(url, '_blank', 'noopener');
                goOrders();
              },
              error: (err) => {
                this.busy = false;
                this.notify.warn(
                  err?.error?.error?.message ||
                    'Order placed, but Squad checkout failed — pay from My orders or at the stall.',
                );
                goOrders();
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
