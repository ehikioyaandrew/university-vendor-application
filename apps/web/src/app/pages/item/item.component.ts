import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { MediaAsset, assetUrl } from '../../core/media';
import { Order, Product, Review, orderCheckoutUrl, paidCallbackUrl } from '../../core/models';
import { PosthogService } from '../../core/posthog.service';
import { SavedService } from '../../core/saved.service';
import { SessionService } from '../../core/session.service';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

@Component({
  selector: 'app-item',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    DecimalPipe,
    NgTemplateOutlet,
    CountdownComponent,
    ProductCardComponent,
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
  private readonly posthog = inject(PosthogService);

  item: Product | null = null;
  order: Order | null = null;
  reviews: Review[] = [];
  gallery: MediaAsset[] = [];
  activeImage = 0;
  zoomed = false;
  zoomX = '50%';
  zoomY = '50%';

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

  get campusShort() {
    const name = this.item?.shop?.university?.name || 'Campus';
    return name.split(/\s+/)[0] || name;
  }

  get stallInitial() {
    return (this.item?.shop?.name?.trim()?.[0] || 'S').toUpperCase();
  }

  get lineTotal() {
    return (Number(this.item?.price || 0) * this.quantity).toLocaleString('en-NG');
  }

  get buyNext() {
    const id = this.item?.documentId;
    return { next: id ? `/items/${id}` : '/market' };
  }

  get includedRows() {
    return [
      'Pay with Paystack — stall sees paid orders instantly',
      'Show your pickup code at the stall',
      'Stall keeps the listed price; campus fee is separate',
      'Report a problem from My orders if anything’s off',
    ];
  }

  reviewStars(stars?: number | null) {
    const n = Math.max(0, Math.min(5, Math.round(Number(stars) || 0)));
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }

  reviewAuthor(row: Review) {
    const anyRow = row as Review & { author?: { displayName?: string; username?: string } | string };
    if (typeof anyRow.author === 'string' && anyRow.author.trim()) return anyRow.author.trim();
    if (anyRow.author && typeof anyRow.author === 'object') {
      return anyRow.author.displayName || anyRow.author.username || 'Campus student';
    }
    return 'Campus student';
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
    this.notify.info('Sign in as a student to order.');
    void this.router.navigate(['/buy'], { queryParams: this.buyNext });
  }

  addToCart() {
    if (!this.item || !this.canBuy) return;
    this.withBuyer((token) => {
      this.busy = true;
      this.api
        .cartUpsert(token, { product: this.item!.documentId, quantity: this.quantity, mode: 'add' })
        .subscribe({
        next: () => {
          this.busy = false;
          this.posthog.capture('product_added_to_cart', {
            product_id: this.item!.documentId,
            quantity: this.quantity,
            price: this.item!.price,
          });
          this.notify.ok(`Added ${this.quantity} to cart.`);
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not add to cart.');
        },
      });
    });
  }

  orderPickup(pay: 'paystack' | 'cash' = 'paystack') {
    if (!this.item || !this.canBuy) return;
    this.withBuyer((token) => {
      const email = this.checkoutEmail();
      if (pay === 'paystack' && !email) {
        this.notify.fail('Add a real email for the Paystack receipt.');
        return;
      }
      this.busy = true;
      this.api
        .placeOrder(token, {
          product: this.item!.documentId,
          quantity: this.quantity,
          fulfillment: 'pickup',
          pay,
          ...(email ? { email } : {}),
          ...(this.note.trim() ? { note: this.note.trim() } : {}),
        })
        .subscribe({
          next: (response) => {
            this.order = response.data;
            this.posthog.capture('order_placed', {
              product_id: this.item!.documentId,
              quantity: this.quantity,
              payment_method: pay,
              amount: response.data.amount,
            });
            this.posthog.log('order placed', { payment_method: pay, quantity: this.quantity });
            const productId = this.item!.documentId;
            // Clear matching cart line even if API deploy is behind (avoids double order).
            this.api.cart(token).subscribe({
              next: (cart) => {
                const hit = (cart.data?.items || []).find((row) => row.product?.documentId === productId);
                if (hit?.documentId) this.api.cartRemove(token, hit.documentId).subscribe({ error: () => undefined });
              },
              error: () => undefined,
            });
            const goOrders = () =>
              void this.router.navigate(['/orders'], {
                queryParams: { pay: response.data.documentId },
              });
            if (pay === 'cash') {
              this.busy = false;
              this.notify.ok('Order placed — pay cash / transfer when you collect.');
              goOrders();
              return;
            }
            this.api.payWithPaystack(token, response.data.documentId, { email, callbackUrl: paidCallbackUrl() }).subscribe({
              next: (paid) => {
                this.order = paid.data;
                const url = paid.meta?.checkoutUrl || orderCheckoutUrl(paid.data);
                if (!url) {
                  this.busy = false;
                  goOrders();
                  return;
                }
                this.notify.ok('Opening Paystack — you’ll come back here after paying.');
                window.location.assign(url);
              },
              error: (err) => {
                this.busy = false;
                this.notify.warn(
                  err?.error?.error?.message ||
                    'Order saved, but Paystack failed — pay from My orders or cash at the stall.',
                );
                goOrders();
              },
            });
          },
          error: (err) => {
            this.busy = false;
            this.posthog.log('order placement failed', { payment_method: pay, http_status: Number(err?.status) || 0 }, 'warn');
            this.notify.fail(err?.error?.error?.message || 'Could not place that order.');
          },
        });
    });
  }

  private checkoutEmail() {
    if (this.email.trim()) return this.email.trim();
    const userEmail = String(this.session.user()?.email || '').trim();
    if (userEmail && !userEmail.includes('@buyers.oja.local')) return userEmail;
    return this.order?.buyerEmail?.trim() || '';
  }

  payAgain() {
    const token = this.session.token();
    if (!token || !this.order) return;
    const email = this.checkoutEmail();
    if (!email) {
      this.notify.fail('Add an email on My orders to open Paystack checkout.');
      return;
    }
    this.busy = true;
    this.api.payWithPaystack(token, this.order.documentId, { email, callbackUrl: paidCallbackUrl() }).subscribe({
      next: (paid) => {
        this.order = paid.data;
        const url = paid.meta?.checkoutUrl || orderCheckoutUrl(paid.data);
        if (url) window.location.assign(url);
        else this.busy = false;
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not open Paystack.');
      },
    });
  }
}
