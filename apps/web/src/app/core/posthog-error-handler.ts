import { ErrorHandler, Injectable, inject } from '@angular/core';
import { PosthogService } from './posthog.service';

/**
 * Angular's global error handler: forwards every error the app does not catch
 * (template, lifecycle, event handler and unhandled promise errors inside the
 * Angular zone) to PostHog error tracking, then keeps the default console logging.
 */
@Injectable()
export class PosthogErrorHandler implements ErrorHandler {
  private readonly posthog = inject(PosthogService);

  handleError(error: unknown): void {
    this.posthog.captureException(error);
    console.error(error);
  }
}
