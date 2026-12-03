import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Category, Product, University } from '../../core/models';

type CampusChip = { key: string; label: string };

@Component({
  selector: 'app-auth-stage',
  imports: [RouterLink, DecimalPipe],
  templateUrl: './auth-stage.component.html',
})
export class AuthStageComponent {
  private readonly api = inject(ApiService);
  tickets: Product[] = [];
  categories: Category[] = [];
  universities: University[] = [];
  /** Campuses with live stalls; falls back to all onboarded universities. */
  liveCampuses: CampusChip[] = [];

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
          this.liveCampuses = this.universities.map((row) => this.chipFromUniversity(row)).filter(Boolean) as CampusChip[];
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

  get line() {
    return 'The market your group chat already knows.';
  }

  get campusChips(): CampusChip[] {
    if (this.liveCampuses.length) return this.liveCampuses;
    const fromList = this.universities.map((row) => this.chipFromUniversity(row)).filter(Boolean) as CampusChip[];
    return fromList.length ? fromList : [{ key: 'soon', label: 'Campus coming soon' }];
  }

  get categoryNames() {
    const names = this.categories.map((category) => category.name).filter(Boolean);
    return names.length ? names : ['Stalls opening soon'];
  }

  /** Seamless marquee track: double only when 2+ names. */
  loop<T>(items: T[]) {
    if (items.length <= 1) return items;
    return [...items, ...items];
  }

  private chipFromUniversity(row: Pick<University, 'documentId' | 'name' | 'slug' | 'location'>): CampusChip | null {
    const name = row.name?.trim();
    if (!name) return null;
    const location = row.location?.trim();
    return {
      key: row.documentId || row.slug || name,
      label: location ? `${name} · ${location}` : name,
    };
  }
}
