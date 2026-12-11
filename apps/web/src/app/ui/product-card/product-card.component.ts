import { DecimalPipe } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { productPhoto } from '../../core/media';
import { Product } from '../../core/models';

const swatches = ['#ff5c14', '#0f766e', '#1d4e89', '#b54708', '#344054', '#9a3412'];

@Component({
  selector: 'app-product-card',
  imports: [RouterLink, DecimalPipe],
  templateUrl: './product-card.component.html',
  styleUrl: './product-card.component.scss',
  host: { class: 'block h-full' },
})
export class ProductCardComponent {
  @Input({ required: true }) product!: Product;
  @Input() showShop = true;
  @Input() showCategory = false;
  /** Marketplace actions: add to cart + save for later */
  @Input() showActions = false;
  @Input() saved = false;
  @Input() cartBusy = false;
  @Output() readonly addToCart = new EventEmitter<Product>();
  @Output() readonly toggleSaved = new EventEmitter<Product>();

  get photoUrl() {
    return productPhoto(this.product);
  }

  get isSoldOut() {
    if (this.product.stock != null) return Number(this.product.stock) <= 0;
    return !!this.product.soldOut;
  }

  get hasSale() {
    const compare = Number(this.product.compareAtPrice);
    return !this.isSoldOut && Number.isFinite(compare) && compare > Number(this.product.price);
  }

  get discountPct() {
    if (!this.hasSale) return 0;
    const compare = Number(this.product.compareAtPrice);
    return Math.max(1, Math.round(((compare - Number(this.product.price)) / compare) * 100));
  }

  get ratingAvg() {
    const rating = this.product.rating;
    return rating && rating.count > 0 ? rating.average : null;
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

  onCart(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    if (this.isSoldOut || this.cartBusy) return;
    this.addToCart.emit(this.product);
  }

  onSave(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    this.toggleSaved.emit(this.product);
  }
}
