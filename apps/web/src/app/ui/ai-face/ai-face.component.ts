import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-ai-face',
  templateUrl: './ai-face.component.html',
  styleUrl: './ai-face.component.scss',
})
export class AiFaceComponent {
  @Input() name = 'Pawpaw';
  @Input() color = '#ff6a00';
  @Input() emoji = '🧡';
  @Input() busy = false;
  @Input() size: 'sm' | 'md' | 'lg' = 'md';
}
