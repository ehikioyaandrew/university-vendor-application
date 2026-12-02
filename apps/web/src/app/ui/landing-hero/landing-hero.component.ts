import { Component, DestroyRef, Input, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import { HomepageSlide } from '../../core/models';
import { assetUrl, resolveMediaPath } from '../../core/media';

@Component({
  selector: 'app-landing-hero',
  imports: [RouterLink],
  templateUrl: './landing-hero.component.html',
  host: { class: 'block' },
})
export class LandingHeroComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  @Input() set slides(rows: HomepageSlide[]) {
    this.items = (rows || []).filter((row) => row.active !== false);
    this.index = 0;
  }

  items: HomepageSlide[] = [];
  index = 0;

  get slide(): HomepageSlide | undefined {
    return this.items[this.index];
  }

  constructor() {
    interval(6500)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.items.length < 2) return;
        this.index = (this.index + 1) % this.items.length;
      });
  }

  pick(i: number) {
    this.index = i;
  }

  src(slide: HomepageSlide) {
    const uploaded = assetUrl(slide.image);
    if (uploaded) return uploaded;
    return resolveMediaPath(slide.imageUrl) || '';
  }

  go(slide?: HomepageSlide | null) {
    const href = String(slide?.ctaHref || '/market').trim() || '/market';
    if (href.startsWith('http')) {
      window.open(href, '_blank', 'noopener');
      return;
    }
    this.router.navigateByUrl(href);
  }
}
