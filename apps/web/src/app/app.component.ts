import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { LoadingService } from './core/loading.service';
import { PosthogService } from './core/posthog.service';
import { PushService } from './core/push.service';
import { SessionService } from './core/session.service';
import { ThemeService } from './core/theme.service';
import { BodeDeskComponent } from './ui/bode-desk/bode-desk.component';
import { OjaLoaderComponent } from './ui/oja-loader/oja-loader.component';
import { UpdateBannerComponent } from './ui/update-banner/update-banner.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastModule, OjaLoaderComponent, BodeDeskComponent, UpdateBannerComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  readonly loading = inject(LoadingService);

  constructor() {
    // Apply locked Direction A light/dark tokens before child routes paint.
    inject(ThemeService);
    // Init analytics (no-op without posthogKey); identify returning sessions.
    const posthog = inject(PosthogService);
    posthog.identify(inject(SessionService).user());
    inject(PushService).init();
  }
}
