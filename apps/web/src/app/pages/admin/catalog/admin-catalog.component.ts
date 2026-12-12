import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { Category, University } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { SessionService } from '../../../core/session.service';
import { FieldComponent } from '../../../ui/field/field.component';

type CatalogKind = 'category' | 'campus';

@Component({
  selector: 'app-admin-catalog',
  imports: [
    FormsModule,
    FieldComponent,
    ButtonModule,
    CardModule,
    DialogModule,
    InputTextModule,
    TableModule,
  ],
  templateUrl: './admin-catalog.component.html',
  styleUrl: './admin-catalog.component.scss',
})
export class AdminCatalogComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);
  private readonly notify = inject(NotifyService);

  categories: Category[] = [];
  universities: University[] = [];
  busy = false;
  lookingUp = false;

  editorOpen = false;
  editorKind: CatalogKind = 'category';
  editorId = '';
  editorName = '';
  editorBlurb = '';
  editorLocation = '';
  editorLatitude = '';
  editorLongitude = '';

  confirmOpen = false;
  confirmKind: CatalogKind = 'category';
  confirmId = '';
  confirmName = '';

  constructor() {
    this.reload();
    this.realtime.connect({ allowGuest: false });
    const off = this.realtime.onAdminRefresh(() => this.reload());
    inject(DestroyRef).onDestroy(() => {
      off();
      this.realtime.release();
    });
  }

  get editorTitle() {
    const noun = this.editorKind === 'category' ? 'category' : 'campus';
    return this.editorId ? `Edit ${noun}` : `Add ${noun}`;
  }

  reload() {
    const token = this.session.token();
    if (!token) return;
    this.api.adminCategories(token).subscribe({
      next: (response) => (this.categories = response.data ?? []),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load categories.'),
    });
    this.api.adminUniversities(token).subscribe({
      next: (response) => (this.universities = response.data ?? []),
      error: (err) => this.notify.fail(err?.error?.error?.message || 'Could not load campuses.'),
    });
  }

  openCreate(kind: CatalogKind) {
    this.editorKind = kind;
    this.editorId = '';
    this.editorName = '';
    this.editorBlurb = '';
    this.editorLocation = '';
    this.editorLatitude = '';
    this.editorLongitude = '';
    this.editorOpen = true;
  }

  openEditCategory(row: Category) {
    this.editorKind = 'category';
    this.editorId = row.documentId;
    this.editorName = row.name;
    this.editorBlurb = row.blurb || '';
    this.editorLocation = '';
    this.editorLatitude = '';
    this.editorLongitude = '';
    this.editorOpen = true;
  }

  openEditCampus(row: University) {
    this.editorKind = 'campus';
    this.editorId = row.documentId;
    this.editorName = row.name;
    this.editorLocation = row.location || '';
    this.editorLatitude = row.latitude == null || row.latitude === '' ? '' : String(row.latitude);
    this.editorLongitude = row.longitude == null || row.longitude === '' ? '' : String(row.longitude);
    this.editorOpen = true;
  }

  closeEditor() {
    this.editorOpen = false;
    this.editorId = '';
    this.editorName = '';
    this.editorLocation = '';
    this.editorLatitude = '';
    this.editorLongitude = '';
  }

  get campusEditorReady() {
    if (!this.editorName.trim() || !this.editorLocation.trim()) return false;
    const latitude = Number(this.editorLatitude);
    const longitude = Number(this.editorLongitude);
    return Number.isFinite(latitude) && Number.isFinite(longitude);
  }

  lookupCampusPlace() {
    const token = this.session.token();
    const name = this.editorName.trim();
    if (!token || name.length < 3) {
      this.notify.fail('Type the school name first, then look it up.');
      return;
    }
    this.lookingUp = true;
    this.api.adminGeocodeCampus(token, name).subscribe({
      next: (response) => {
        this.lookingUp = false;
        const hit = response.data;
        this.editorLocation = hit.location || this.editorLocation;
        this.editorLatitude = String(hit.latitude);
        this.editorLongitude = String(hit.longitude);
        this.notify.ok(hit.label ? `Found: ${hit.label}` : 'Location filled from the map.');
      },
      error: (err) => {
        this.lookingUp = false;
        this.notify.fail(err?.error?.error?.message || 'Could not look up that school.');
      },
    });
  }

  saveEditor() {
    const token = this.session.token();
    const name = this.editorName.trim();
    if (!token || !name) return;
    this.busy = true;

    if (this.editorKind === 'category') {
      this.api
        .adminSaveCategory(token, {
          name,
          blurb: this.editorBlurb.trim(),
          ...(this.editorId ? { documentId: this.editorId } : {}),
        })
        .subscribe({
          next: () => {
            this.busy = false;
            this.notify.ok(this.editorId ? 'Category updated.' : 'Category added.');
            this.closeEditor();
            this.reload();
          },
          error: (err) => {
            this.busy = false;
            this.notify.fail(err?.error?.error?.message || 'Could not save category.');
          },
        });
      return;
    }

    if (!this.campusEditorReady) {
      this.busy = false;
      this.notify.fail('Look up the school on the map, or add location and coordinates.');
      return;
    }

    this.api
      .adminSaveUniversity(token, {
        name,
        location: this.editorLocation.trim(),
        latitude: Number(this.editorLatitude),
        longitude: Number(this.editorLongitude),
        ...(this.editorId ? { documentId: this.editorId } : {}),
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.notify.ok(this.editorId ? 'Campus updated.' : 'Campus added.');
          this.closeEditor();
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(err?.error?.error?.message || 'Could not save campus.');
        },
      });
  }

  askRemoveCategory(row: Category) {
    this.confirmKind = 'category';
    this.confirmId = row.documentId;
    this.confirmName = row.name;
    this.confirmOpen = true;
  }

  askRemoveCampus(row: University) {
    this.confirmKind = 'campus';
    this.confirmId = row.documentId;
    this.confirmName = row.name;
    this.confirmOpen = true;
  }

  closeConfirm() {
    this.confirmOpen = false;
    this.confirmId = '';
    this.confirmName = '';
  }

  confirmRemove() {
    const token = this.session.token();
    if (!token || !this.confirmId) return;
    this.busy = true;

    const done = (label: string) => {
      this.busy = false;
      this.notify.ok(`${label} removed.`);
      this.closeConfirm();
      this.reload();
    };
    const fail = (fallback: string, err: { error?: { error?: { message?: string } } }) => {
      this.busy = false;
      this.notify.fail(err?.error?.error?.message || fallback);
    };

    if (this.confirmKind === 'category') {
      this.api.adminDeleteCategory(token, this.confirmId).subscribe({
        next: () => done(this.confirmName),
        error: (err) => fail('Could not delete category.', err),
      });
      return;
    }

    this.api.adminDeleteUniversity(token, this.confirmId).subscribe({
      next: () => done(this.confirmName),
      error: (err) => fail('Could not delete campus.', err),
    });
  }
}
