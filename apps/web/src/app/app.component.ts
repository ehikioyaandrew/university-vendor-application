import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { LoadingService } from './core/loading.service';
import { OjaLoaderComponent } from './ui/oja-loader/oja-loader.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastModule, OjaLoaderComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  readonly loading = inject(LoadingService);
}
