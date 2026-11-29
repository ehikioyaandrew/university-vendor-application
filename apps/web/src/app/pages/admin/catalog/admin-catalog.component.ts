import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../../core/api.service';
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
    MessageModule,
    TableModule,
  ],
  templateUrl: './admin-catalog.component.html',
  styleUrl: './admin-catalog.component.scss',
})
export class AdminCatalogComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);
  private readonly realtime = inject(RealtimeService);

  categories: Category[] = [];
  universities: University[] = [];
  error = '';
  note = '';
  busy = false;

  editorOpen = false;
  editorKind: CatalogKind = 'category';
  editorId = '';
  editorName = '';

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
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load categories.'),
    });
    this.api.adminUniversities(token).subscribe({
      next: (response) => (this.universities = response.data ?? []),
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load campuses.'),
    });
  }

  openCreate(kind: CatalogKind) {
    this.error = '';
    this.note = '';
    this.editorKind = kind;
    this.editorId = '';
    this.editorName = '';
    this.editorOpen = true;
  }

  openEditCategory(row: Category) {
    this.error = '';
    this.note = '';
    this.editorKind = 'category';
    this.editorId = row.documentId;
    this.editorName = row.name;
    this.editorOpen = true;
  }

  openEditCampus(row: University) {
    this.error = '';
    this.note = '';
    this.editorKind = 'campus';
    this.editorId = row.documentId;
    this.editorName = row.name;
    this.editorOpen = true;
  }

  closeEditor() {
    this.editorOpen = false;
    this.editorId = '';
    this.editorName = '';
  }

  saveEditor() {
    const token = this.session.token();
    const name = this.editorName.trim();
    if (!token || !name) return;
    this.busy = true;
    this.error = '';

    if (this.editorKind === 'category') {
      this.api
        .adminSaveCategory(token, {
          name,
          ...(this.editorId ? { documentId: this.editorId } : {}),
        })
        .subscribe({
          next: () => {
            this.busy = false;
            this.note = this.editorId ? 'Category updated.' : 'Category added.';
            this.closeEditor();
            this.reload();
          },
          error: (err) => {
            this.busy = false;
            this.error = err?.error?.error?.message || 'Could not save category.';
          },
        });
      return;
    }

    this.api
      .adminSaveUniversity(token, {
        name,
        ...(this.editorId ? { documentId: this.editorId } : {}),
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.note = this.editorId ? 'Campus updated.' : 'Campus added.';
          this.closeEditor();
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not save campus.';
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
    this.error = '';

    const done = (label: string) => {
      this.busy = false;
      this.note = `${label} removed.`;
      this.closeConfirm();
      this.reload();
    };
    const fail = (fallback: string, err: { error?: { error?: { message?: string } } }) => {
      this.busy = false;
      this.error = err?.error?.error?.message || fallback;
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
