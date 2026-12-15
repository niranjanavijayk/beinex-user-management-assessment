import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';

export interface Option { value: string; label: string; }

@Component({
  selector: 'app-multi-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="msel">
      <button type="button" class="msel__btn" [attr.aria-label]="ariaLabel()" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        <span>{{ label() }}</span><span aria-hidden="true">▾</span>
      </button>
      @if (open()) {
        <div class="msel__menu" role="listbox">
          @for (o of options(); track o.value) {
            <label class="msel__opt">
              <input type="checkbox" [checked]="selected().includes(o.value)" (change)="flip(o.value)" /> {{ o.label }}
            </label>
          }
        </div>
      }
    </div>
  `,
  host: { '(document:click)': 'outside($event)', '(document:keydown.escape)': 'open.set(false)' },
})
export class MultiSelectComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly options = input.required<Option[]>();
  readonly selected = input<string[]>([]);
  readonly allLabel = input('All');
  readonly ariaLabel = input('Filter');
  readonly changed = output<string[]>();
  protected readonly open = signal(false);
  protected readonly label = computed(() => {
    const s = this.selected();
    return s.length ? this.options().filter((o) => s.includes(o.value)).map((o) => o.label).join(', ') : this.allLabel();
  });

  protected flip(v: string): void {
    const s = this.selected();
    this.changed.emit(s.includes(v) ? s.filter((x) => x !== v) : [...s, v]);
  }
  protected outside(e: Event): void {
    if (!this.host.nativeElement.contains(e.target)) this.open.set(false);
  }
}
