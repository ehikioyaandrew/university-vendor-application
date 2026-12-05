import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-auth-doors',
  imports: [RouterLink],
  template: `
    <div class="flex flex-wrap gap-2" role="navigation" aria-label="Account door">
      <a
        routerLink="/buy"
        class="inline-flex items-center justify-center rounded-full px-3.5 py-2 text-sm font-extrabold no-underline transition"
        [class]="
          active === 'student'
            ? 'bg-oja-soft text-oja-ink'
            : 'border border-[color:var(--line)] bg-transparent text-oja-muted hover:text-oja-ink'
        "
        [attr.aria-current]="active === 'student' ? 'page' : null"
      >
        Student
      </a>
      <a
        [routerLink]="sellerLink"
        class="inline-flex items-center justify-center rounded-full px-3.5 py-2 text-sm font-extrabold no-underline transition"
        [class]="
          active === 'seller'
            ? 'bg-oja-soft text-oja-ink'
            : 'border border-[color:var(--line)] bg-transparent text-oja-muted hover:text-oja-ink'
        "
        [attr.aria-current]="active === 'seller' ? 'page' : null"
      >
        Seller
      </a>
    </div>
  `,
})
export class AuthDoorsComponent {
  /** Public doors only — Admin never listed. */
  @Input({ required: true }) active!: 'student' | 'seller';
  /** Seller door target: login or open-stall signup. */
  @Input() sellerLink: '/login' | '/signup' = '/login';
}
