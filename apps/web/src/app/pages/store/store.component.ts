import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Review, Shop } from '../../core/models';
import { shopIsOpen } from '../../core/shop-open';
import { HeaderComponent } from '../../shell/header/header.component';
import { SiteFooterComponent } from '../../shell/site-footer/site-footer.component';
import { PhotoComponent } from '../../shell/photo/photo.component';
import { CountdownComponent } from '../../ui/countdown/countdown.component';
import { ProductCardComponent } from '../../ui/product-card/product-card.component';

@Component({
  selector: 'app-store',
  imports: [
    HeaderComponent,
    SiteFooterComponent,
    PhotoComponent,
    CountdownComponent,
    ProductCardComponent,
    DecimalPipe,
  ],
  templateUrl: './store.component.html',
  styleUrl: './store.component.scss',
})
export class StoreComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  shop: Shop | null = null;
  reviews: Review[] = [];

  get opening() {
    return !!this.shop && !shopIsOpen(this.shop);
  }

  get avgStars() {
    if (!this.reviews.length) return 0;
    return this.reviews.reduce((sum, row) => sum + Number(row.stars || 0), 0) / this.reviews.length;
  }

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.api.shop(id).subscribe({ next: (response) => (this.shop = response.data) });
    this.api.reviews(id).subscribe({
      next: (response) => (this.reviews = response.data ?? []),
      error: () => (this.reviews = []),
    });
  }
}
