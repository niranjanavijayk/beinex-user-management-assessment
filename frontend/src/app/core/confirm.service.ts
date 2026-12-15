import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

/** Promise-based confirm modal. Guards and the delete flow `await` it; <app-confirm-host> renders it. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly pending = signal<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  ask(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => this.pending.set({ ...opts, resolve }));
  }
  answer(ok: boolean): void {
    this.pending()?.resolve(ok);
    this.pending.set(null);
  }
}
