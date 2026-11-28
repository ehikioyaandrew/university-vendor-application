import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../core/api.service';
import { Category, University } from '../../core/models';
import { SessionService } from '../../core/session.service';
import { FieldComponent } from '../../ui/field/field.component';

@Component({
  selector: 'app-admin-catalog',
  imports: [FormsModule, FieldComponent, ButtonModule, InputTextModule, MessageModule, TableModule],
  templateUrl: './admin-catalog.component.html',
  styleUrl: './admin-catalog.component.scss',
})
export class AdminCatalogComponent {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionService);

  categories: Category[] = [];
  universities: University[] = [];
  categoryName = '';
  universityName = '';
  editingCategory: Category | null = null;
  editingUniversity: University | null = null;
  error = '';
  note = '';
  busy = false;

  constructor() {
    this.reload();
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
      error: (err) => (this.error = err?.error?.error?.message || 'Could not load universities.'),
    });
  }

  editCategory(row: Category) {
    this.editingCategory = row;
    this.categoryName = row.name;
  }

  saveCategory() {
    const token = this.session.token();
    if (!token || !this.categoryName.trim()) return;
    this.busy = true;
    this.api
      .adminSaveCategory(token, {
        name: this.categoryName.trim(),
        ...(this.editingCategory ? { documentId: this.editingCategory.documentId } : {}),
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.categoryName = '';
          this.editingCategory = null;
          this.note = 'Category saved.';
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not save category.';
        },
      });
  }

  removeCategory(row: Category) {
    const token = this.session.token();
    if (!token) return;
    this.api.adminDeleteCategory(token, row.documentId).subscribe({
      next: () => {
        this.note = `${row.name} removed.`;
        this.reload();
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not delete category.'),
    });
  }

  editUniversity(row: University) {
    this.editingUniversity = row;
    this.universityName = row.name;
  }

  saveUniversity() {
    const token = this.session.token();
    if (!token || !this.universityName.trim()) return;
    this.busy = true;
    this.api
      .adminSaveUniversity(token, {
        name: this.universityName.trim(),
        ...(this.editingUniversity ? { documentId: this.editingUniversity.documentId } : {}),
      })
      .subscribe({
        next: () => {
          this.busy = false;
          this.universityName = '';
          this.editingUniversity = null;
          this.note = 'Campus saved.';
          this.reload();
        },
        error: (err) => {
          this.busy = false;
          this.error = err?.error?.error?.message || 'Could not save campus.';
        },
      });
  }

  removeUniversity(row: University) {
    const token = this.session.token();
    if (!token) return;
    this.api.adminDeleteUniversity(token, row.documentId).subscribe({
      next: () => {
        this.note = `${row.name} removed.`;
        this.reload();
      },
      error: (err) => (this.error = err?.error?.error?.message || 'Could not delete campus.'),
    });
  }
}
