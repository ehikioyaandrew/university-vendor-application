import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Category } from '../../core/models';

@Component({
  selector: 'app-category-chips',
  templateUrl: './category-chips.component.html',
  styleUrl: './category-chips.component.scss',
})
export class CategoryChipsComponent {
  @Input() categories: Category[] = [];
  @Input() selected = '';
  @Output() selectedChange = new EventEmitter<string>();

  pick(id: string) {
    this.selectedChange.emit(id);
  }
}
