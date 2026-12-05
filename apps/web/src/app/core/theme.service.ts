import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';

export type OjaTheme = 'light' | 'dark';

const STORAGE_KEY = 'oja.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  readonly mode = signal<OjaTheme>(this.readInitial());

  constructor() {
    effect(() => this.apply(this.mode()));
  }

  toggle() {
    this.mode.update((mode) => (mode === 'light' ? 'dark' : 'light'));
  }

  set(mode: OjaTheme) {
    this.mode.set(mode);
  }

  private readInitial(): OjaTheme {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* private mode */
    }
    return this.doc.defaultView?.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  private apply(mode: OjaTheme) {
    const root = this.doc.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.dataset['theme'] = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* ignore */
    }
  }
}
