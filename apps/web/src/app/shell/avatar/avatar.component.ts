import { Component, Input } from '@angular/core';

const paints = [
  { bg: '#ff6a00', fg: '#ffffff' },
  { bg: '#0f766e', fg: '#ffffff' },
  { bg: '#1d4e89', fg: '#ffffff' },
  { bg: '#b54708', fg: '#ffffff' },
  { bg: '#344054', fg: '#ffffff' },
  { bg: '#9a3412', fg: '#ffffff' },
];

export function avatarInitials(name: string) {
  const parts = String(name || 'Oja')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'OJ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function avatarPaint(name: string) {
  let hash = 0;
  for (const char of name || 'Oja') hash = (hash + char.charCodeAt(0) * 17) % 997;
  return paints[hash % paints.length];
}

@Component({
  selector: 'app-avatar',
  templateUrl: './avatar.component.html',
  styleUrl: './avatar.component.scss',
})
export class AvatarComponent {
  @Input() name = 'Oja';
  @Input() src: string | null = null;
  @Input() size: 'sm' | 'md' | 'lg' = 'md';
  broken = false;

  get paint() {
    return avatarPaint(this.name);
  }

  get initials() {
    return avatarInitials(this.name);
  }

  get showPhoto() {
    return !!this.src && !this.broken;
  }
}
