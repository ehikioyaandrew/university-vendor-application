import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ApiService } from '../../../core/api.service';
import { assetUrl, resolveMediaPath } from '../../../core/media';
import { HomepageSlide } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

@Component({
  selector: 'app-admin-homepage',
  imports: [
    FormsModule,
    FieldComponent,
    ButtonModule,
    DialogModule,
    InputTextModule,
    InputNumberModule,
    TextareaModule,
    ToggleSwitchModule,
    MessageModule,
    TableModule,
  ],
  templateUrl: './admin-homepage.component.html',
  styleUrl: './admin-homepage.component.scss',
})
export class AdminHomepageComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);

  slides: HomepageSlide[] = [];
  error = '';
  note = '';
  busy = false;
  editorOpen = false;
  editorId = '';
  title = '';
  subtitle = '';
  ctaLabel = 'Browse the market';
  ctaHref = '/market';
  imageUrl = '';
  sortOrder = 0;
  active = true;
  private photo: File | null = null;

  constructor() {
    this.reload();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onHeroRefresh(() => {
      this.note = 'Ada or another admin updated the hero — list refreshed.';
      this.reload();
    });
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  preview(row: HomepageSlide) {
    return assetUrl(row.image) || resolveMediaPath(row.imageUrl) || '';
  }

  reload() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminHomepageSlides(token).subscribe({
      next: (response) => (this.slides = response.data ?? []),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load hero slides.'),
    });
  }

  openCreate() {
    this.error = '';
    this.note = '';
    this.editorId = '';
    this.title = '';
    this.subtitle = '';
    this.ctaLabel = 'Browse the market';
    this.ctaHref = '/market';
    this.imageUrl = '';
    this.sortOrder = this.slides.length;
    this.active = true;
    this.photo = null;
    this.editorOpen = true;
  }

  openEdit(row: HomepageSlide) {
    this.error = '';
    this.note = '';
    this.editorId = row.documentId;
    this.title = row.title;
    this.subtitle = row.subtitle || '';
    this.ctaLabel = row.ctaLabel || 'Browse the market';
    this.ctaHref = row.ctaHref || '/market';
    this.imageUrl = row.imageUrl || '';
    this.sortOrder = row.sortOrder ?? 0;
    this.active = row.active !== false;
    this.photo = null;
    this.editorOpen = true;
  }

  pick(event: Event) {
    const input = event.target as HTMLInputElement;
    this.photo = input.files?.[0] ?? null;
  }

  save() {
    const token = this.session.token();
    if (!token) return;
    const title = this.title.trim();
    if (title.length < 2) {
      this.error = 'Add a slide title.';
      return;
    }
    this.busy = true;
    this.error = '';
    const payload = {
      documentId: this.editorId || undefined,
      title,
      subtitle: this.subtitle.trim(),
      ctaLabel: this.ctaLabel.trim(),
      ctaHref: this.ctaHref.trim() || '/market',
      imageUrl: this.imageUrl.trim(),
      sortOrder: this.sortOrder,
      active: this.active,
    };

    const finish = (image?: number) => {
      this.api.adminSaveHomepageSlide(token, { ...payload, ...(image ? { image } : {}) }).subscribe({
        next: () => {
          this.busy = false;
          this.editorOpen = false;
          this.note = 'Hero slide saved. Landing will pick it up on refresh.';
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not save that slide.';
        },
      });
    };

    if (!this.photo) {
      finish();
      return;
    }
    this.api.upload(token, this.photo).subscribe({
      next: (files) => (files[0]?.id ? finish(files[0].id) : ((this.busy = false), (this.error = 'Upload failed.'))),
      error: () => {
        this.busy = false;
        this.error = 'Could not upload that image.';
      },
    });
  }

  remove(row: HomepageSlide) {
    const token = this.session.token();
    if (!token) return;
    if (!confirm(`Remove “${row.title}” from the hero?`)) return;
    this.api.adminDeleteHomepageSlide(token, row.documentId).subscribe({
      next: () => {
        this.note = 'Slide removed.';
        this.reload();
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not delete that slide.'),
    });
  }
}
