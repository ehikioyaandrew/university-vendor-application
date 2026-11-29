import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-field',
  templateUrl: './field.component.html',
  host: { class: 'block' }
})
export class FieldComponent {
  @Input() label = '';
}
