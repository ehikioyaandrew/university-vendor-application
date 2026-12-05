import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Category } from '../../core/models';
import { categoryIcon } from '../category-icon';

@Component({
  selector: 'app-category-chips',
  templateUrl: './category-chips.component.html',
  styleUrl: './category-chips.component.scss',
})
export class CategoryChipsComponent {
  @Input() categories: Category[] = [];
  @Input() selected = '';
  /** Stick under the site header while the shelf scrolls (landing). */
  @Input() sticky = false;
  @Output() selectedChange = new EventEmitter<string>();

  readonly iconFor = categoryIcon;

  pick(id: string) {
    this.selectedChange.emit(id);
  }
}
