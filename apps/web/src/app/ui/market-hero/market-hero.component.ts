import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, Input, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import { productPhoto } from '../../core/media';
import { Product } from '../../core/models';
import { PhotoComponent } from '../../shell/photo/photo.component';

export interface HeroSlide {
  product: Product;
  line: string;
  cta: string;
  imageUrl: string | null;
}

@Component({
  selector: 'app-market-hero',
  imports: [RouterLink, DecimalPipe, PhotoComponent],
  templateUrl: './market-hero.component.html',
})
export class MarketHeroComponent {
  private readonly destroyRef = inject(DestroyRef);

  /** `landing` = image-only bleed · `bleed` = market full-bleed with brand copy · `panel` = inset card. */
  @Input() mode: 'panel' | 'landing' | 'bleed' = 'panel';

  @Input() set products(items: Product[]) {
    this.slides = buildSlides(items);
    this.index = 0;
  }

  slides: HeroSlide[] = [];
  index = 0;

  constructor() {
    interval(6000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.slides.length < 2) return;
        this.index = (this.index + 1) % this.slides.length;
      });
  }

  pick(i: number) {
    this.index = i;
  }
}

function buildSlides(products: Product[]): HeroSlide[] {
  const lines = [
    'Fresh on campus today.',
    'From a student stall near you.',
    'Collect at the spot. Pay your way.',
    'One market, many vendors.',
  ];
  const picked: Product[] = [];
  const seen = new Set<string>();
  for (const item of products) {
    const stall = item.shop?.documentId;
    if (stall && seen.has(stall)) continue;
    if (stall) seen.add(stall);
    picked.push(item);
    if (picked.length >= 4) break;
  }
  if (!picked.length && products[0]) picked.push(products[0]);
  return picked.map((product, i) => ({
    product,
    line: lines[i % lines.length],
    cta: product.shop?.name ? `Shop ${product.shop.name}` : 'See item',
    imageUrl: productPhoto(product),
  }));
}
