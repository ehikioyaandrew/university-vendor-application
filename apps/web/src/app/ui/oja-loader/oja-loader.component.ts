import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  input,
} from '@angular/core';
import lottie, { AnimationItem } from 'lottie-web';

@Component({
  selector: 'app-oja-loader',
  template: `
    <div class="oja-loader" role="status" [attr.aria-label]="label()">
      <div #stage class="oja-loader-stage" aria-hidden="true"></div>
      @if (label()) {
        <p class="oja-loader-label">{{ label() }}</p>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .oja-loader {
        display: grid;
        justify-items: center;
        gap: 8px;
      }

      .oja-loader-stage {
        width: var(--oja-loader-size, 112px);
        height: var(--oja-loader-size, 112px);
      }

      .oja-loader-stage svg {
        display: block;
        width: 100%;
        height: 100%;
      }

      .oja-loader-label {
        margin: 0;
        color: #1f2a44;
        font-size: 13px;
        font-weight: 800;
        letter-spacing: -0.01em;
      }
    `,
  ],
})
export class OjaLoaderComponent implements AfterViewInit, OnDestroy {
  readonly label = input('Opening the market…');
  readonly src = input('/lottie/oja-bag.json');

  @ViewChild('stage', { static: true }) private stage!: ElementRef<HTMLDivElement>;

  private anim: AnimationItem | null = null;

  ngAfterViewInit() {
    this.anim = lottie.loadAnimation({
      container: this.stage.nativeElement,
      renderer: 'svg',
      loop: true,
      autoplay: true,
      path: this.src(),
    });
  }

  ngOnDestroy() {
    this.anim?.destroy();
    this.anim = null;
  }
}
