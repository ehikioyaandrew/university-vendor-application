import { DecimalPipe } from '@angular/common';
import { Component, Input, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { ThemeService } from '../../core/theme.service';
import { Category, Product, University } from '../../core/models';

type CampusChip = { key: string; label: string };

export type AuthStageVariant = 'student' | 'seller' | 'signup';

@Component({
  selector: 'app-auth-stage',
  imports: [RouterLink, DecimalPipe],
  templateUrl: './auth-stage.component.html',
  styleUrl: './auth-stage.component.scss',
})
export class AuthStageComponent {
  private readonly api = inject(ApiService);
  protected readonly theme = inject(ThemeService);

  /** Which public door this stage represents (Admin never appears here). */
  @Input() door: 'student' | 'seller' = 'student';
  @Input() variant: AuthStageVariant = 'student';
  @Input() badge = 'Campus is live';
  @Input() headline = 'Cart, pickup, Paystack pay.';
  @Input() lead = 'Phone or email you used on campus — then browse stalls that are open now.';
  @Input() image = '/hero/market-fruit.jpg';
  @Input() showTickets = true;
  @Input() showSteps = false;

  tickets: Product[] = [];
  categories: Category[] = [];
  universities: University[] = [];
  liveCampuses: CampusChip[] = [];

  readonly steps = [
    { n: '1', label: 'Campus + stall details' },
    { n: '2', label: 'Pay the plan with Paystack' },
    { n: '3', label: 'Oja review, then go live' },
  ];

  constructor() {
    this.api.products().subscribe({
      next: (response) => (this.tickets = (response.data ?? []).slice(0, 4)),
    });
    this.api.categories().subscribe({
      next: (response) => (this.categories = response.data ?? []),
    });
    this.api.universities().subscribe({
      next: (response) => {
        this.universities = response.data ?? [];
        if (!this.liveCampuses.length) {
          this.liveCampuses = this.universities
            .map((row) => this.chipFromUniversity(row))
            .filter(Boolean) as CampusChip[];
        }
      },
    });
    this.api.shops().subscribe({
      next: (response) => {
        const chips: CampusChip[] = [];
        const seen = new Set<string>();
        for (const shop of response.data ?? []) {
          if (shop.status && shop.status !== 'live') continue;
          const uni = shop.university;
          if (!uni?.name?.trim()) continue;
          const chip = this.chipFromUniversity(uni);
          if (!chip || seen.has(chip.key)) continue;
          seen.add(chip.key);
          chips.push(chip);
        }
        if (chips.length) this.liveCampuses = chips;
      },
    });
  }

  get campusChips(): CampusChip[] {
    if (this.liveCampuses.length) return this.liveCampuses;
    const fromList = this.universities
      .map((row) => this.chipFromUniversity(row))
      .filter(Boolean) as CampusChip[];
    return fromList.length ? fromList : [{ key: 'soon', label: 'Campus coming soon' }];
  }

  get categoryNames() {
    const names = this.categories.map((category) => category.name).filter(Boolean);
    return names.length ? names : ['Stalls opening soon'];
  }

  loop<T>(items: T[]) {
    if (items.length <= 1) return items;
    return [...items, ...items];
  }

  private chipFromUniversity(
    row: Pick<University, 'documentId' | 'name' | 'slug' | 'location'>,
  ): CampusChip | null {
    const name = row.name?.trim();
    if (!name) return null;
    const location = row.location?.trim();
    return {
      key: row.documentId || row.slug || name,
      label: location ? `${name} · ${location}` : name,
    };
  }
}
