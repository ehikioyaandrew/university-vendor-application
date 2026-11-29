import { Component, Input } from '@angular/core';
import { MediaAsset, assetUrl } from '../../core/media';
import { avatarInitials, avatarPaint } from '../avatar/avatar.component';

@Component({
  selector: 'app-photo',
  templateUrl: './photo.component.html',
  styleUrl: './photo.component.scss',
  host: { class: 'relative block h-full w-full' },
})
export class PhotoComponent {
  @Input() file?: MediaAsset | null;
  @Input() alt = '';
  @Input() kind: 'photo' | 'hero-photo' | 'cover' = 'photo';
  useAvatar = false;

  get src() {
    return assetUrl(this.file);
  }

  get paint() {
    return avatarPaint(this.alt || 'Oja');
  }

  get initials() {
    return avatarInitials(this.alt || 'Oja');
  }

  measure(event: Event) {
    const image = event.target as HTMLImageElement;
    if (image.naturalWidth < 8) this.useAvatar = true;
  }
}
