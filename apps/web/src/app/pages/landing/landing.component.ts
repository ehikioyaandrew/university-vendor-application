import { Component, DestroyRef, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../../core/api.service';
import { Category, HomepageReview, HomepageStall, Product, Shop } from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { HeaderComponent } from '../../shell/header/header.component';
import { PhotoComponent } from '../../shell/photo/photo.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { CategoryChipsComponent } from '../../ui/category-chips/category-chips.component';
import { MarketHeroComponent } from '../../ui/market-hero/market-hero.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

@Component({
  selector: 'app-landing',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    ButtonModule,
    MarketHeroComponent,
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
  categories: Category[] = [];
  stalls: HomepageStall[] = [];
  reviews: HomepageReview[] = [];
  centerStalls = false;
  curator = 'Ada';
  categoryId = '';
  shelfLoading = true;

  constructor() {
    this.api.categories().subscribe({ next: (r) => (this.categories = r.data ?? []) });
    this.reloadProducts();
    this.loadShelf();

    // Ada keeps the campus shelf live for guests + buyers.
    this.realtime.connect({ allowGuest: true });
    const off = this.realtime.onShelfRefresh(() => {
      this.reloadProducts();
      this.loadShelf();
    });
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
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

    // Live shops first (items optional). Ada homepage upgrades curation when deployed.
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
}
