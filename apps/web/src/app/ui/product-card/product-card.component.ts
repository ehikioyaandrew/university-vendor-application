import { DecimalPipe } from '@angular/common';
import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { assetUrl } from '../../core/media';
import { Product } from '../../core/models';

const swatches = ['#ff6a00', '#0f766e', '#1d4e89', '#b54708', '#344054', '#9a3412'];

@Component({
  selector: 'app-product-card',
  imports: [RouterLink, DecimalPipe],
  templateUrl: './product-card.component.html',
  host: { class: 'block' },
})
export class ProductCardComponent {
  @Input({ required: true }) product!: Product;
  @Input() showShop = true;
  @Input() showCategory = false;

  get photoUrl() {
    return assetUrl(this.product.image);
  }

  /** Tracked stock wins — restock must clear the badge even if soldOut lagged. */
  get isSoldOut() {
    if (this.product.stock != null) return Number(this.product.stock) <= 0;
    return !!this.product.soldOut;
  }

  get initial() {
    return (this.product.name?.trim()?.[0] || '?').toUpperCase();
  }

  get swatch() {
    const name = this.product.name || 'Oja';
    let hash = 0;
    for (const char of name) hash = (hash + char.charCodeAt(0) * 17) % 997;
    return swatches[hash % swatches.length];
  }
}
