import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { NotifyService } from '../../core/notify.service';
import { Category, Product, Shop, University } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { SavedService } from '../../core/saved.service';
import { SessionService } from '../../core/session.service';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { CategoryChipsComponent } from '../../ui/category-chips/category-chips.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { MarketHeroComponent } from '../../ui/market-hero/market-hero.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

type SortId = 'featured' | 'price-asc' | 'price-desc' | 'name';

@Component({
  selector: 'app-market',
  imports: [
    FormsModule,
    HeaderComponent,
    SiteFooterComponent,
    RouterLink,
    InputTextModule,
    SelectModule,
    CategoryChipsComponent,
    CountdownComponent,
    MarketHeroComponent,
    ProductCardComponent,
  ],
  templateUrl: './market.component.html',
  styleUrl: './market.component.scss',
})
export class MarketComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  private readonly session = inject(SessionService);
  private readonly notify = inject(NotifyService);
  private readonly saved = inject(SavedService);

  products: Product[] = [];
  shops: Shop[] = [];
  incoming: Shop[] = [];
  categories: Category[] = [];
  universities: University[] = [];
  categoryId = '';
  universityId = '';
  query = '';
  searchDraft = '';
  sort: SortId = 'featured';
  loading = true;
  cartBusyId = '';
  private catalogKey = '';
  sortOptions = [
    { label: 'Featured', value: 'featured' as const },
    { label: 'Price: low to high', value: 'price-asc' as const },
    { label: 'Price: high to low', value: 'price-desc' as const },
    { label: 'A–Z', value: 'name' as const },
  ];

  constructor() {
    this.api.categories().subscribe({ next: (response) => (this.categories = response.data ?? []) });
    this.api.universities().subscribe({ next: (response) => (this.universities = response.data ?? []) });
    this.route.queryParamMap.subscribe((params) => this.applyRouteParams(params));

    // Refresh buyer profile so campus lock uses their university, not a guest pick.
    const token = this.session.token();
    if (token && this.session.isBuyer()) {
      this.api.buyerMe(token).subscribe({
        next: (response) => {
          this.session.save(token, response.data);
          const campus = response.data.university?.documentId;
          if (campus) {
            this.session.rememberCampus(campus);
            if (this.route.snapshot.queryParamMap.get('campus') !== campus) {
              this.patchQuery({ campus });
              return;
            }
          }
          this.applyRouteParams(this.route.snapshot.queryParamMap);
        },
        error: () => undefined,
      });
    }

    this.realtime.connect({ allowGuest: true });
    const offs = [
      this.realtime.onShelfRefresh(() => this.reloadCatalog(true)),
      this.realtime.onSiteRefresh(() => {
        this.reloadCatalog(true);
        this.api.categories(true).subscribe({ next: (response) => (this.categories = response.data ?? []) });
        this.api.universities(true).subscribe({ next: (response) => (this.universities = response.data ?? []) });
      }),
    ];
    inject(DestroyRef).onDestroy(() => {
      for (const off of offs) off();
      this.realtime.release();
    });
  }

  private applyRouteParams(params: { get: (key: string) => string | null }) {
    this.query = (params.get('q') ?? '').trim();
    this.searchDraft = this.query;
    this.categoryId = params.get('category') ?? '';
    const profileCampus = this.session.profileCampusId() || '';
    const remembered = this.session.campusId() || '';
    const fromQuery = params.get('campus') ?? '';
    // Logged-in student campus always wins over query / guest memory.
    this.universityId = profileCampus || fromQuery || remembered;
    if (profileCampus) {
      this.session.rememberCampus(profileCampus);
      if (fromQuery !== profileCampus) {
        this.patchQuery({ campus: profileCampus });
        return;
      }
    } else if (this.universityId && fromQuery !== this.universityId) {
      this.patchQuery({ campus: this.universityId });
      return;
    } else if (this.universityId) {
      this.session.rememberCampus(this.universityId);
    }
    const sort = params.get('sort') as SortId | null;
    if (sort && this.sortOptions.some((row) => row.value === sort)) this.sort = sort;
    const key = `${this.universityId}|${this.categoryId}|${this.query}`;
    if (key !== this.catalogKey) {
      this.catalogKey = key;
      this.reloadCatalog();
    }
  }

  get opening() {
    return this.shops.filter((shop) => !shopIsOpen(shop));
  }

  get liveStalls() {
    return this.shops.filter((shop) => shopIsOpen(shop));
  }

  get incomingStalls() {
    return this.incoming;
  }

  get filtered() {
    const q = this.query.toLowerCase();
    return this.products.filter((item) => {
      if (!q) return true;
      return `${item.name} ${item.shop?.name ?? ''} ${item.category?.name ?? ''} ${item.shop?.spot ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }

  get shown() {
    const list = [...this.filtered];
    switch (this.sort) {
      case 'price-asc':
        return list.sort((a, b) => a.price - b.price);
      case 'price-desc':
        return list.sort((a, b) => b.price - a.price);
      case 'name':
        return list.sort((a, b) => a.name.localeCompare(b.name));
      default:
        return list;
    }
  }

  get heroProducts() {
    return this.filtered.length ? this.filtered : this.products;
  }

  get title() {
    return this.categories.find((category) => category.documentId === this.categoryId)?.name ?? 'All items';
  }

  get campusLabel() {
    return this.universities.find((row) => row.documentId === this.universityId)?.name ?? 'Pick a campus';
  }

  /** Logged-in student with a profile campus cannot switch schools. */
  get campusLocked() {
    return !!this.session.profileCampusId();
  }

  get lockedCampusId() {
    return this.session.profileCampusId() || '';
  }

  setCategory(id: string) {
    this.patchQuery({ category: id || null });
  }

  setCampus(id: string) {
    if (this.campusLocked) return;
    if (id) this.session.rememberCampus(id);
    this.patchQuery({ campus: id || null });
  }

  setSort(sort: SortId) {
    this.sort = sort;
    this.patchQuery({ sort: sort === 'featured' ? null : sort });
  }

  applySearch() {
    this.patchQuery({ q: this.searchDraft.trim() || null });
  }

  clearFilters() {
    this.searchDraft = '';
    const campus = this.lockedCampusId || this.universityId || null;
    this.router.navigate(['/market'], {
      queryParams: campus ? { campus } : {},
    });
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
      void this.router.navigate(['/buy'], { queryParams: { next: '/market' } });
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

  private patchQuery(patch: Record<string, string | null>) {
    const next = {
      q: this.query || null,
      category: this.categoryId || null,
      campus: this.universityId || null,
      sort: this.sort === 'featured' ? null : this.sort,
      ...patch,
    };
    this.router.navigate(['/market'], {
      queryParams: next,
      queryParamsHandling: 'merge',
    });
  }

  private reloadCatalog(quiet = false) {
    if (!this.universityId) {
      this.products = [];
      this.shops = [];
      this.incoming = [];
      this.loading = false;
      return;
    }
    if (!quiet) this.loading = true;
    const filters = {
      universityId: this.universityId,
      categoryId: this.categoryId || undefined,
      q: this.query || undefined,
    };
    this.api.products(filters, quiet).subscribe({
      next: (response) => {
        this.products = response.data ?? [];
        this.loading = false;
      },
      error: () => {
        if (!quiet) this.products = [];
        this.loading = false;
      },
    });
    this.api.shops({ universityId: this.universityId }, quiet).subscribe({
      next: (response) => (this.shops = response.data ?? []),
      error: () => {
        if (!quiet) this.shops = [];
      },
    });
    this.api.incomingShops({ universityId: this.universityId }, quiet).subscribe({
      next: (response) => (this.incoming = response.data ?? []),
      error: () => {
        if (!quiet) this.incoming = [];
      },
    });
  }
}
