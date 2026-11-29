import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  template: `
    <footer class="mt-12 border-t border-oja-ink/10 bg-white/60">
      <div
        class="mx-auto flex w-[min(1180px,calc(100%-2rem))] flex-wrap items-center justify-between gap-2.5 py-6"
      >
        <a routerLink="/" class="font-sans text-[22px] font-extrabold tracking-tight text-oja lowercase"
          >oja</a
        >
        <p class="m-0 text-[13px] font-bold text-oja-muted">© {{ year }} Oja · Campus market for student stalls</p>
      </div>
    </footer>
  `,
})
export class SiteFooterComponent {
  readonly year = new Date().getFullYear();
}
