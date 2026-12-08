import { ApplicationConfig, ErrorHandler, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { routes } from './app.routes';
import { loadingInterceptor } from './core/loading.interceptor';
import { PosthogErrorHandler } from './core/posthog-error-handler';
import { OjaPreset } from './theme';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withInterceptors([loadingInterceptor])),
    provideAnimationsAsync(),
    MessageService,
    { provide: ErrorHandler, useClass: PosthogErrorHandler },
    providePrimeNG({
      theme: {
        preset: OjaPreset,
        options: { darkModeSelector: false },
      },
    }),
  ],
};
