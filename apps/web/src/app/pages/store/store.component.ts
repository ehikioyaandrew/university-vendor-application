import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { SavedService } from '../../core/saved.service';
import { SessionService } from '../../core/session.service';
import { Product, Review, Shop } from '../../core/models';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { PhotoComponent } from '../../shell/photo/photo.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

type SortKey = 'popular' | 'price-asc' | 'price-desc' | 'name';

@Component({
  selector: 'app-store',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    PhotoComponent,
    CountdownComponent,
    ProductCardComponent,
    DecimalPipe,
    FormsModule,
    ButtonModule,
    SelectModule,
    RouterLink,
  ],
  templateUrl: './store.component.html',
  styleUrl: './store.component.scss',
})
export class StoreComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);
  readonly saved = inject(SavedService);

  shop: Shop | null = null;
  reviews: Review[] = [];
  loading = true;

  query = '';
  categoryId = 'all';
  sort: SortKey = 'popular';
  tab: 'shelf' | 'saved' | 'reviews' = 'shelf';
  cartBusyId = '';

  readonly sortOptions: { label: string; value: SortKey }[] = [
    { label: 'Featured', value: 'popular' },
    { label: 'Price: low to high', value: 'price-asc' },
    { label: 'Price: high to low', value: 'price-desc' },
    { label: 'Name A–Z', value: 'name' },
  ];

  private readonly filterTick = signal(0);

  get opening() {
    return !!this.shop && !shopIsOpen(this.shop);
  }

  get avgStars() {
    if (!this.reviews.length) return 0;
    return this.reviews.reduce((sum, row) => sum + Number(row.stars || 0), 0) / this.reviews.length;
  }

  get products(): Product[] {
    return this.shop?.products ?? [];
  }

  get categories() {
    const map = new Map<string, string>();
    for (const row of this.products) {
      if (row.category?.documentId && row.category.name) {
        map.set(row.category.documentId, row.category.name);
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }

  readonly visibleProducts = computed(() => {
    this.filterTick();
    let rows = [...this.products];
    const q = this.query.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (row) =>
          row.name?.toLowerCase().includes(q) ||
          row.description?.toLowerCase().includes(q) ||
          row.category?.name?.toLowerCase().includes(q),
      );
    }
    if (this.categoryId !== 'all') {
      rows = rows.filter((row) => row.category?.documentId === this.categoryId);
    }
    if (this.sort === 'price-asc') rows.sort((a, b) => Number(a.price) - Number(b.price));
    if (this.sort === 'price-desc') rows.sort((a, b) => Number(b.price) - Number(a.price));
    if (this.sort === 'name') rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return rows;
  });

  get savedInStall(): Product[] {
    const ids = new Set(this.saved.all());
    return this.products.filter((row) => ids.has(row.documentId));
  }

  get inStockCount() {
    return this.products.filter((row) => {
      if (row.stock != null) return Number(row.stock) > 0;
      return !row.soldOut;
    }).length;
  }

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.api.shop(id).subscribe({
      next: (response) => {
        this.shop = response.data;
        this.loading = false;
        this.bumpFilters();
      },
      error: () => {
        this.loading = false;
        this.notify.fail('Could not load this stall.');
      },
    });
    this.api.reviews(id).subscribe({
      next: (response) => (this.reviews = response.data ?? []),
      error: () => (this.reviews = []),
    });
  }

  bumpFilters() {
    this.filterTick.update((n) => n + 1);
  }

  setCategory(id: string) {
    this.categoryId = id;
    this.bumpFilters();
  }

  setSort(value: SortKey) {
    this.sort = value;
    this.bumpFilters();
  }

  onQueryChange() {
    this.bumpFilters();
  }

  clearFilters() {
    this.query = '';
    this.categoryId = 'all';
    this.sort = 'popular';
    this.bumpFilters();
  }

  isSaved(product: Product) {
    return this.saved.has(product.documentId);
  }

  toggleSaved(product: Product) {
    const nowSaved = this.saved.toggle(product.documentId);
    this.notify.ok(nowSaved ? 'Saved for later.' : 'Removed from saved.');
  }

  addToCart(product: Product) {
    const token = this.session.token();
    if (!token) {
      this.notify.info('Sign in to add items to your cart.');
      void this.router.navigate(['/items', product.documentId]);
      return;
    }
    this.cartBusyId = product.documentId;
    this.api.cartUpsert(token, { product: product.documentId, quantity: 1 }).subscribe({
      next: () => {
        this.cartBusyId = '';
        this.notify.ok(`${product.name} added to cart.`);
      },
      error: (err) => {
        this.cartBusyId = '';
        this.notify.fail(err?.error?.error?.message || 'Could not add to cart.');
      },
    });
  }

  copyLink() {
    const url = window.location.href;
    void navigator.clipboard?.writeText(url).then(
      () => this.notify.ok('Stall link copied.'),
      () => this.notify.fail('Could not copy link.'),
    );
  }
}
