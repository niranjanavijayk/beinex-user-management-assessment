import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
  action?: { label: string; run: () => void };
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  show(message: string, opts: { kind?: Toast['kind']; action?: Toast['action']; durationMs?: number } = {}): void {
    const id = ++this.seq;
    this.toasts.update((l) => [...l, { id, kind: opts.kind ?? 'success', message, action: opts.action }]);
    setTimeout(() => this.dismiss(id), opts.durationMs ?? (opts.action ? 5000 : 4000));
  }
  success(m: string) { this.show(m); }
  error(m: string) { this.show(m, { kind: 'error', durationMs: 6000 }); }
  dismiss(id: number): void { this.toasts.update((l) => l.filter((t) => t.id !== id)); }
}
