import { Component, EventEmitter, Input, Output } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-phone-stage',
  imports: [RouterLink],
  templateUrl: './phone-stage.component.html',
})
export class PhoneStageComponent {
  @Input() showSignOut = false;
  @Output() readonly signedOut = new EventEmitter<void>();
}
