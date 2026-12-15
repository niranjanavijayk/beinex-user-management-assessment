import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { ConfirmService } from '../core/confirm.service';

/** Right-hand 520 px panel over a dimmed page. Closes with ✕, Esc or a click on the backdrop. */
@Component({
  selector: 'app-side-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel-backdrop" (click)="closed.emit()"></div>
    <aside #panel class="panel" role="dialog" aria-modal="true" [attr.aria-label]="title()" tabindex="-1">
      <header class="panel__head">
        <div>
          <h2 class="panel__title">{{ title() }}</h2>
          <p class="panel__sub">{{ subtitle() }}</p>
        </div>
        <button type="button" class="icon-btn" aria-label="Close panel" (click)="closed.emit()">✕</button>
      </header>
      <div class="panel__body"><ng-content /></div>
      <ng-content select="[panelFooter]" />
    </aside>
  `,
  host: { '(document:keydown.escape)': 'esc()' },
})
export class SidePanelComponent {
  private readonly confirm = inject(ConfirmService);
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly closed = output<void>();
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  constructor() { afterNextRender(() => this.panel().nativeElement.focus()); }
  protected esc(): void { if (!this.confirm.pending()) this.closed.emit(); }
}
