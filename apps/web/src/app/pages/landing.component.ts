import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ApiService } from '../core/api.service';
import { Category, Product } from '../core/models';
import { HeaderComponent } from '../shell/header.component';
import { CategoryChipsComponent } from '../ui/category-chips/category-chips.component';
import { MarketHeroComponent } from '../ui/market-hero/market-hero.component';
import { ProductCardComponent } from '../ui/product-card/product-card.component';

@Component({
  selector: 'app-landing',
  imports: [HeaderComponent, ButtonModule, MarketHeroComponent, CategoryChipsComponent, ProductCardComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
})
export class LandingComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  products: Product[] = [];
  categories: Category[] = [];
  categoryId = '';

  constructor() {
    this.api.categories().subscribe({ next: (r) => (this.categories = r.data ?? []) });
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

  open(path: string) {
    this.router.navigateByUrl(path);
  }

  browse() {
    const query = this.categoryId ? { category: this.categoryId } : {};
    this.router.navigate(['/market'], { queryParams: query });
  }
}
