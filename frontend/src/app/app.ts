import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmHostComponent, ProgressBarComponent, ToastHostComponent } from './shared/hosts.component';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, ProgressBarComponent, ToastHostComponent, ConfirmHostComponent],
  template: `<app-progress-bar /><router-outlet /><app-toast-host /><app-confirm-host />`,
})
export class App {}
