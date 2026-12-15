import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ConfirmService } from '../core/confirm.service';
import { LoadingService } from '../core/loading.service';
import { ToastService } from '../core/toast.service';

@Component({
  selector: 'app-progress-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (loading.busy()) { <div class="progress" role="progressbar" aria-label="Loading"><div class="progress__bar"></div></div> }`,
})
export class ProgressBarComponent { protected readonly loading = inject(LoadingService); }

@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" aria-live="polite">
      @for (t of toasts.toasts(); track t.id) {
        <div class="toast" [class.toast--error]="t.kind === 'error'" role="status">
          <span class="toast__icon" aria-hidden="true">{{ t.kind === 'error' ? '!' : '✓' }}</span>
          <span class="toast__msg">{{ t.message }}</span>
          @if (t.action; as a) {
            <button type="button" class="toast__action" (click)="a.run(); toasts.dismiss(t.id)">{{ a.label }}</button>
          }
        </div>
      }
    </div>
  `,
})
export class ToastHostComponent { protected readonly toasts = inject(ToastService); }

@Component({
  selector: 'app-confirm-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (confirm.pending(); as c) {
      <div class="modal-backdrop" (click)="confirm.answer(false)" (keydown.escape)="confirm.answer(false)">
        <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" (click)="$event.stopPropagation()">
          <h2 id="confirm-title" class="modal__title">{{ c.title }}</h2>
          <p class="modal__text">{{ c.message }}</p>
          <div class="modal__actions">
            <button #cancel type="button" class="btn btn--secondary" (click)="confirm.answer(false)">Cancel</button>
            <button type="button" class="btn" [class.btn--danger]="c.danger" [class.btn--primary]="!c.danger" (click)="confirm.answer(true)">{{ c.confirmLabel }}</button>
          </div>
        </div>
      </div>
    }
  `,
  host: { '(document:keydown.escape)': 'confirm.pending() && confirm.answer(false)' },
})
export class ConfirmHostComponent {
  protected readonly confirm = inject(ConfirmService);
  private readonly cancel = viewChild<ElementRef<HTMLButtonElement>>('cancel');
  constructor() {
    // Focus starts on Cancel (Figure 9b).
    effect(() => { if (this.confirm.pending()) setTimeout(() => this.cancel()?.nativeElement.focus(), 0); });
  }
}
