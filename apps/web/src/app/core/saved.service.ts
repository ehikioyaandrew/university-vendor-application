import { Injectable, computed, signal } from '@angular/core';

const KEY = 'oja.saved.productIds';

/** Local “Save for later” list (wishlist) until a server wishlist exists. */
@Injectable({ providedIn: 'root' })
export class SavedService {
  private readonly ids = signal<string[]>(this.read());

  readonly count = computed(() => this.ids().length);
  readonly all = computed(() => this.ids());

  has(productId: string) {
    return this.ids().includes(productId);
  }

  toggle(productId: string) {
    const id = String(productId || '').trim();
    if (!id) return false;
    const next = this.has(id) ? this.ids().filter((row) => row !== id) : [...this.ids(), id];
    this.ids.set(next);
    this.write(next);
    return this.has(id);
  }

  remove(productId: string) {
    const next = this.ids().filter((row) => row !== productId);
    this.ids.set(next);
    this.write(next);
  }

  private read(): string[] {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  private write(ids: string[]) {
    try {
      localStorage.setItem(KEY, JSON.stringify(ids));
    } catch {
      /* ignore quota */
    }
  }
}
