import { DecimalPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ApiService } from '../../../core/api.service';
import { NotifyService } from '../../../core/notify.service';
import { PosthogService } from '../../../core/posthog.service';
import { assetUrl } from '../../../core/media';
import { Category, Product, ProductDetail } from '../../../core/models';
import { FieldComponent } from '../../../ui/field/field.component';
import { StallStore } from '../stall.store';

const swatches = ['#ff6a00', '#0f766e', '#1d4e89', '#b54708', '#344054', '#9a3412'];

@Component({
  selector: 'app-dash-items',
  imports: [
    FormsModule,
    DecimalPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    InputNumberModule,
    SelectModule,
    TextareaModule,
    MessageModule,
    ToggleSwitchModule,
    FieldComponent,
  ],
  templateUrl: './items.component.html',
  styleUrl: './items.component.scss',
})
export class DashItemsComponent {
  readonly stall = inject(StallStore);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly posthog = inject(PosthogService);

  query = '';
  filterId: 'all' | 'none' | string = 'all';
  modalOpen = false;
  editingId = '';
  itemName = '';
  price = 0;
  compareAtPrice: number | null = null;
  category = '';
  description = '';
  unit = '';
  stock: number | null = null;
  lowStockAt: number | null = 3;
  trackStock = false;
  soldOut = false;
  dailyQuantity: number | null = null;
  readyInMinutes: number | null = null;
  details: ProductDetail[] = [{ label: '', value: '' }];
  kemiNotes = '';
  busy = false;
  kemiBusy = false;
  private photo: File | null = null;
  private galleryFiles: File[] = [];

  constructor() {
    if (!this.category && this.stall.categories[0]) this.category = this.stall.categories[0].documentId;
  }

  get products(): Product[] {
    return this.stall.shop?.products ?? [];
  }

  get count() {
    return this.products.length;
  }

  get editing() {
    return !!this.editingId;
  }

  get dialogTitle() {
    return this.editing ? 'Edit item' : 'Add item';
  }

  /** Live -N% preview when was-price is above sale price. */
  get salePreview() {
    const price = Number(this.price);
    const compare = Number(this.compareAtPrice);
    if (!Number.isFinite(price) || !Number.isFinite(compare) || compare <= price || price < 0) return 0;
    return Math.max(1, Math.round(((compare - price) / compare) * 100));
  }

  get uncategorized() {
    return this.products.filter((item) => !item.category?.documentId).length;
  }

  get categoryChips() {
    return this.stall.categories.map((cat) => ({
      id: cat.documentId,
      name: cat.name,
      count: this.products.filter((item) => item.category?.documentId === cat.documentId).length,
    }));
  }

  get filtered() {
    const q = this.query.trim().toLowerCase();
    return this.products.filter((item) => {
      if (this.filterId === 'none' && item.category?.documentId) return false;
      if (this.filterId !== 'all' && this.filterId !== 'none' && item.category?.documentId !== this.filterId) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.name,
        item.category?.name,
        item.description,
        item.unit,
        ...(item.details ?? []).flatMap((row) => [row.label, row.value]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  get lowStockItems() {
    return this.products.filter((item) => this.isLowStock(item));
  }

  isSoldOut(item: Product) {
    if (item.stock != null) return Number(item.stock) <= 0;
    return !!item.soldOut;
  }

  isLowStock(item: Product) {
    if (this.isSoldOut(item) || item.stock == null) return false;
    const floor = item.lowStockAt ?? 3;
    return item.stock > 0 && item.stock <= floor;
  }

  setFilter(id: string) {
    this.filterId = id;
    if (id !== 'all' && id !== 'none') this.category = id;
  }

  photoUrl(item: Product) {
    return assetUrl(item.image);
  }

  initial(name: string) {
    return (name?.trim()?.[0] || '?').toUpperCase();
  }

  swatch(name: string) {
    let hash = 0;
    for (const char of name || 'Oja') hash = (hash + char.charCodeAt(0) * 17) % 997;
    return swatches[hash % swatches.length];
  }

  openCreate() {
    this.resetForm();
    if (!this.category && this.stall.categories[0]) this.category = this.stall.categories[0].documentId;
    if (this.filterId !== 'all' && this.filterId !== 'none') this.category = this.filterId;
    this.modalOpen = true;
  }

  openEdit(item: Product) {
    this.resetForm();
    this.editingId = item.documentId;
    this.itemName = item.name;
    this.price = item.price;
    this.compareAtPrice = item.compareAtPrice ?? null;
    this.category = item.category?.documentId || this.stall.categories[0]?.documentId || '';
    this.description = item.description || '';
    this.unit = item.unit || '';
    this.trackStock = item.stock != null;
    this.stock = item.stock ?? null;
    this.lowStockAt = item.lowStockAt ?? 3;
    this.soldOut = !!item.soldOut;
    this.dailyQuantity = item.dailyQuantity ?? null;
    this.readyInMinutes = item.readyInMinutes ?? null;
    this.details = item.details?.length
      ? item.details.map((row) => ({ label: row.label, value: row.value }))
      : [{ label: '', value: '' }];
    this.modalOpen = true;
  }

  closeModal() {
    this.modalOpen = false;
    this.resetForm();
  }

  addDetail() {
    if (this.details.length >= 8) return;
    this.details = [...this.details, { label: '', value: '' }];
  }

  removeDetail(index: number) {
    this.details = this.details.filter((_, i) => i !== index);
    if (!this.details.length) this.details = [{ label: '', value: '' }];
  }

  pick(event: Event) {
    const input = event.target as HTMLInputElement;
    this.photo = input.files?.[0] ?? null;
  }

  pickGallery(event: Event) {
    const input = event.target as HTMLInputElement;
    this.galleryFiles = Array.from(input.files || []).slice(0, 6);
  }

  askKemi() {
    const token = this.stall.token;
    const notes = this.kemiNotes.trim() || [this.itemName, this.price, this.description].filter(Boolean).join(' ');
    if (!token || notes.length < 4) {
      this.notify.fail('Tell Kemi the item in a short sentence (name + price helps).');
      return;
    }
    this.kemiBusy = true;
    this.api.aiListingDraft(token, notes).subscribe({
      next: (response) => {
        this.kemiBusy = false;
        const draft = response.meta?.draft || {};
        if (typeof draft['name'] === 'string') this.itemName = draft['name'];
        if (typeof draft['price'] === 'number') this.price = draft['price'];
        if (typeof draft['description'] === 'string') this.description = draft['description'];
        if (typeof draft['unit'] === 'string') this.unit = draft['unit'];
        const categoryId = String(draft['categoryId'] || '');
        const hint = String(draft['categoryHint'] || '');
        if (categoryId) {
          this.category = categoryId;
          this.api.categories().subscribe({
            next: (cats) => {
              this.stall.categories = cats.data ?? [];
              if (!this.stall.categories.some((cat) => cat.documentId === categoryId) && hint) {
                this.stall.categories = [
                  ...this.stall.categories,
                  { documentId: categoryId, name: hint, slug: hint.toLowerCase() } as Category,
                ];
              }
              this.category = categoryId;
            },
          });
        } else {
          const match = this.stall.categories.find((cat) => cat.name.toLowerCase() === hint.toLowerCase());
          if (match) this.category = match.documentId;
        }
        const details = draft['details'];
        if (Array.isArray(details) && details.length) {
          this.details = details
            .filter((row): row is ProductDetail => !!row && typeof row === 'object')
            .map((row) => ({ label: String((row as ProductDetail).label || ''), value: String((row as ProductDetail).value || '') }))
            .filter((row) => row.label && row.value);
          if (!this.details.length) this.details = [{ label: '', value: '' }];
        }
        this.notify.ok(response.meta?.summary || 'Kemi filled a draft — review and save.');
      },
      error: (err) => {
        this.kemiBusy = false;
        this.notify.fail(err?.error?.error?.message || 'Kemi could not draft that item.');
      },
    });
  }

  private resetForm() {
    this.editingId = '';
    this.itemName = '';
    this.price = 0;
    this.compareAtPrice = null;
    this.description = '';
    this.unit = '';
    this.trackStock = false;
    this.stock = null;
    this.lowStockAt = 3;
    this.soldOut = false;
    this.dailyQuantity = null;
    this.readyInMinutes = null;
    this.details = [{ label: '', value: '' }];
    this.kemiNotes = '';
    this.photo = null;
    this.galleryFiles = [];
  }

  removeEditing() {
    const item = this.products.find((row) => row.documentId === this.editingId);
    if (item) this.remove(item);
  }

  remove(item: Product) {
    const token = this.stall.token;
    if (!token) return;
    if (!confirm(`Delete “${item.name}” from your shelf?`)) return;
    this.busy = true;
    this.api.deleteProduct(token, item.documentId).subscribe({
      next: () => {
        this.busy = false;
        if (this.editingId === item.documentId) this.closeModal();
        this.stall.load();
      },
      error: (err) => {
        this.busy = false;
        this.notify.fail(err?.error?.error?.message || 'Could not delete that item.');
      },
    });
  }

  save() {
    const token = this.stall.token;
    if (!token) return;
    if (!this.category) {
      this.notify.fail('Pick a category first.');
      return;
    }
    this.busy = true;
    const details = this.details
      .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
      .filter((row) => row.label && row.value);

    const stock = this.trackStock ? Math.max(0, Number(this.stock) || 0) : null;
    // Restock clears sold-out so Ada's market shelf goes live again.
    const soldOut = this.trackStock ? stock === 0 : this.soldOut;
    const compareAtPrice =
      this.compareAtPrice == null || Number.isNaN(Number(this.compareAtPrice))
        ? null
        : Math.max(0, Math.round(Number(this.compareAtPrice) || 0));
    const payload = {
      name: this.itemName.trim(),
      price: Number(this.price),
      compareAtPrice: compareAtPrice && compareAtPrice > 0 ? compareAtPrice : null,
      category: this.category,
      description: this.description.trim(),
      unit: this.unit.trim(),
      details,
      stock,
      lowStockAt: this.trackStock ? Math.max(0, Number(this.lowStockAt) || 0) : null,
      dailyQuantity:
        this.dailyQuantity == null || this.dailyQuantity === ('' as unknown)
          ? null
          : Math.max(0, Math.round(Number(this.dailyQuantity) || 0)),
      readyInMinutes:
        this.readyInMinutes == null || this.readyInMinutes === ('' as unknown)
          ? null
          : Math.max(0, Math.round(Number(this.readyInMinutes) || 0)),
      ...(this.editing ? { soldOut } : {}),
    };

    const finish = (image?: number, gallery?: number[]) => {
      const body = {
        ...payload,
        ...(image ? { image } : {}),
        ...(gallery?.length ? { gallery } : {}),
      };
      const request = this.editing
        ? this.api.updateProduct(token, this.editingId, body)
        : this.api.addProduct(token, body);

      const isNew = !this.editing;
      request.subscribe({
        next: () => {
          if (isNew) {
            this.posthog.capture('product_listed', {
              category_id: this.category,
              price: payload.price,
              has_image: !!image,
              tracks_stock: this.trackStock,
            });
          }
          this.busy = false;
          this.modalOpen = false;
          this.filterId = this.category || 'all';
          this.resetForm();
          this.stall.load();
        },
        error: (err) => {
          this.busy = false;
          this.notify.fail(
            err?.error?.error?.message || (this.editing ? 'Could not update item.' : 'That item was not saved.'),
          );
        },
      });
    };

    const uploads = [
      ...(this.photo ? [this.photo] : []),
      ...this.galleryFiles,
    ];
    if (!uploads.length) {
      finish();
      return;
    }

    let done = 0;
    const ids: number[] = [];
    let failed = false;
    for (const file of uploads) {
      this.api.uploadShopMedia(token, file).subscribe({
        next: (files) => {
          if (failed) return;
          const id = files[0]?.id;
          if (!id) {
            failed = true;
            this.busy = false;
            this.notify.fail('That photo was not saved.');
            return;
          }
          ids.push(id);
          done += 1;
          if (done === uploads.length) {
            const cover = this.photo ? ids[0] : undefined;
            const gallery = this.photo ? ids.slice(1) : ids;
            finish(cover, gallery);
          }
        },
        error: () => {
          if (failed) return;
          failed = true;
          this.busy = false;
          this.notify.fail('That photo was not saved.');
        },
      });
    }
  }
}
