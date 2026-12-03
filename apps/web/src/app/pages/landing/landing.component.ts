import { Component, DestroyRef, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { Category, HomepageReview, HomepageSlide, HomepageStall, Product, Shop } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { PhotoComponent } from '../../shell/photo/photo.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { CategoryChipsComponent } from '../../ui/category-chips/category-chips.component';
import { LandingHeroComponent } from '../../ui/landing-hero/landing-hero.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

@Component({
  selector: 'app-landing',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    ButtonModule,
    LandingHeroComponent,
    CategoryChipsComponent,
    ProductCardComponent,
    PhotoComponent,
    RouterLink,
  ],
  templateUrl: './landing.component.html',
})
export class LandingComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  products: Product[] = [];
  heroSlides: HomepageSlide[] = [];
  categories: Category[] = [];
  stalls: HomepageStall[] = [];
  reviews: HomepageReview[] = [];
  centerStalls = false;
  curator = 'Ada';
  categoryId = '';
  shelfLoading = true;

  constructor() {
    this.api.categories().subscribe({ next: (r) => (this.categories = r.data ?? []) });
    this.reloadHero();
    this.reloadProducts();
    this.loadShelf();

    this.realtime.connect({ allowGuest: true });
    const offs = [
      this.realtime.onShelfRefresh(() => {
        this.reloadProducts();
        this.loadShelf();
      }),
      this.realtime.onHeroRefresh(() => this.reloadHero()),
      this.realtime.onSiteRefresh(() => {
        this.reloadProducts();
        this.loadShelf();
        this.reloadHero();
        this.api.categories().subscribe({ next: (r) => (this.categories = r.data ?? []) });
      }),
    ];
    inject(DestroyRef).onDestroy(() => {
      for (const off of offs) off();
      this.realtime.release();
    });
  }

  private reloadHero() {
    this.api.homepageSlides().subscribe({
      next: (response) => {
        const rows = response.data ?? [];
        this.heroSlides = rows.length ? rows : this.fallbackSlides();
      },
      error: () => (this.heroSlides = this.fallbackSlides()),
    });
  }

  private reloadProducts() {
    this.api.products().subscribe({
      next: (response) => (this.products = response.data ?? []),
      error: () => (this.products = []),
    });
  }

  get categoriesFromProducts() {
    return this.categories.length ? this.categories : [];
  }

  get shown() {
    if (!this.categoryId) return this.products.slice(0, 8);
    return this.products.filter((item) => item.category?.documentId === this.categoryId).slice(0, 8);
  }

  stars(n: number) {
    const count = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    return '★'.repeat(count) + '☆'.repeat(5 - count);
  }

  open(path: string) {
    this.router.navigateByUrl(path);
  }

  browse() {
    const query = this.categoryId ? { category: this.categoryId } : {};
    this.router.navigate(['/market'], { queryParams: query });
  }

  private loadShelf() {
    this.shelfLoading = true;

    this.api.shops().subscribe({
      next: (response) => {
        const shops = (response.data ?? []).slice(0, 4);
        this.applyStalls(
          shops.map((shop) => this.toStall(shop)),
          shops.length === 1,
        );
      },
      error: () => {
        this.stalls = [];
        this.centerStalls = false;
        this.shelfLoading = false;
      },
    });

    this.api.homepage().subscribe({
      next: (response) => {
        const shelf = response.data;
        if (!shelf || typeof shelf !== 'object' || !('stalls' in shelf)) return;
        if (shelf.stalls?.length) {
          this.applyStalls(shelf.stalls, !!shelf.center);
          this.curator = shelf.agent || 'Ada';
        }
        if (shelf.reviews?.length) this.reviews = shelf.reviews;
      },
      error: () => {
        /* shops already filled the shelf */
      },
    });
  }

  private applyStalls(stalls: HomepageStall[], center: boolean) {
    this.stalls = stalls;
    this.centerStalls = center || stalls.length === 1;
    this.shelfLoading = false;
  }

  private toStall(shop: Shop): HomepageStall {
    return {
      documentId: shop.documentId,
      name: shop.name,
      spot: shop.spot,
      opensAt: shop.opensAt,
      cover: shop.cover,
      university: shop.university,
      productCount: shop.products?.length ?? 0,
    };
  }

  /** Local starter art (Pinterest/market mood) until admin slides exist on the API. */
  private fallbackSlides(): HomepageSlide[] {
    return [
      {
        documentId: 'local-1',
        title: 'Campus stalls. One cart.',
        subtitle: 'Order from live stalls, pay with Squad, pick up at the spot — not another waitlist.',
        imageUrl: '/hero/market-fruit.jpg',
        ctaLabel: 'Browse the market',
        ctaHref: '/market',
        active: true,
      },
      {
        documentId: 'local-2',
        title: 'Skip the group-chat hunt.',
        subtitle: 'Clear prices, real stock, pickup when ready — food to chargers on one shelf.',
        imageUrl: '/hero/street-grill.jpg',
        ctaLabel: 'See stalls',
        ctaHref: '/market',
        active: true,
      },
      {
        documentId: 'local-3',
        title: 'Stalls keep the list price.',
        subtitle: 'Small checkout fee for students. Sellers see what they listed — run the desk.',
        imageUrl: '/hero/campus-crowd.jpg',
        ctaLabel: 'Open a stall',
        ctaHref: '/signup',
        active: true,
      },
      {
        documentId: 'local-4',
        title: 'Collect at the stall.',
        subtitle: 'Drinks, chops, wigs, chargers — whatever your campus is selling today.',
        imageUrl: '/hero/fresh-produce.jpg',
        ctaLabel: 'Shop now',
        ctaHref: '/market',
        active: true,
      },
    ];
  }
}
