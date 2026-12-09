import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { StallStore } from '../stall.store';

@Component({
  selector: 'app-dash-public',
  imports: [RouterLink, ButtonModule, TagModule],
  templateUrl: './public.component.html',
  styleUrl: './public.component.scss',
})
export class DashPublicComponent {
  readonly stall = inject(StallStore);
  linkCopied = false;

  get publicUrl() {
    const id = this.stall.shop?.documentId;
    if (!id || typeof window === 'undefined') return '';
    return `${window.location.origin}/shops/${id}`;
  }

  get publicPath() {
    const id = this.stall.shop?.documentId;
    return id ? `/shops/${id}` : '';
  }

  get itemLabel() {
    return 'Live on campus market';
  }

  async copyPublicLink() {
    const url = this.publicUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.linkCopied = true;
      setTimeout(() => (this.linkCopied = false), 2000);
    } catch {
      this.linkCopied = false;
    }
  }
}
