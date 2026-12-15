import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { UserService } from '../core/user.service';
import { initials } from '../core/time';

const cache = new Map<string, string>(); // avatar url → object URL

/** Photo (fetched as a blob so the Bearer header is sent) or, if none, initials. */
@Component({
  selector: 'app-user-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src(); as s) {
      <img class="avatar" [src]="s" [alt]="name()" [style.width.px]="size()" [style.height.px]="size()" />
    } @else {
      <span class="avatar avatar--initials" [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="size() * 0.38"
        aria-hidden="true">{{ initialsText() }}</span>
    }
  `,
  host: { class: 'avatar-host' },
})
export class UserAvatarComponent {
  private readonly users = inject(UserService);
  readonly name = input('');
  readonly url = input('');
  readonly size = input(36);
  protected readonly src = signal<string | null>(null);
  protected initialsText = () => initials(this.name());

  constructor() {
    effect((onCleanup) => {
      const u = this.url();
      if (!u) return this.src.set(null);
      const hit = cache.get(u);
      if (hit) return this.src.set(hit);
      const sub = this.users.avatarBlob(u).subscribe({
        next: (b) => { const o = URL.createObjectURL(b); cache.set(u, o); this.src.set(o); },
        error: () => this.src.set(null),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
}
