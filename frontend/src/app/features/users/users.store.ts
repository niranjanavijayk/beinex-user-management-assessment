import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, forkJoin, map } from 'rxjs';
import { Role, Status, User, UserQuery } from '../../core/models';
import { UserService } from '../../core/user.service';

export interface Summary { total: number; active: number; inactive: number; admins: number; }

/**
 * State of the user list (one instance per /users route). The API pages with an opaque cursor, so the
 * store remembers the cursor of every page it has seen; jumping ahead walks the cursors in order.
 */
@Injectable()
export class UsersStore {
  private readonly api = inject(UserService);
  readonly pageSize = 6;

  readonly items = signal<User[]>([]);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly pageIndex = signal(0);
  readonly summary = signal<Summary | null>(null);

  readonly q = signal('');
  readonly roles = signal<Role[]>([]);
  readonly statuses = signal<Status[]>([]);

  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));
  readonly pages = computed(() => Array.from({ length: this.pageCount() }, (_, i) => i));
  readonly from = computed(() => (this.total() === 0 ? 0 : this.pageIndex() * this.pageSize + 1));
  readonly to = computed(() => this.pageIndex() * this.pageSize + this.items().length);
  readonly hasFilters = computed(() => !!this.q().trim() || this.roles().length > 0 || this.statuses().length > 0);

  private cursors: (string | undefined)[] = [undefined];
  private seq = 0;

  setSearch(q: string): void { if (q !== this.q()) { this.q.set(q); void this.restart(); } }
  setRoles(r: Role[]): void { this.roles.set(r); void this.restart(); }
  setStatuses(s: Status[]): void { this.statuses.set(s); void this.restart(); }
  clearFilters(): void { this.q.set(''); this.roles.set([]); this.statuses.set([]); void this.restart(); }

  /** First page again (after a filter change or a create, so the new user is on top). */
  restart(): Promise<void> { this.cursors = [undefined]; return this.goTo(0); }

  /** Same page again (after an update / delete); also re-counts the summary cards. */
  refresh(): Promise<void> {
    this.cursors = this.cursors.slice(0, this.pageIndex() + 1);
    this.loadSummary();
    return this.goTo(this.pageIndex());
  }

  /** After a create: first page + new counts. */
  reloadAll(): Promise<void> { this.loadSummary(); return this.restart(); }

  loadSummary(): void {
    const count = (q: UserQuery) => this.api.list({ ...q, limit: 1 }).pipe(map((p) => p.total));
    forkJoin([count({}), count({ status: ['active'] }), count({ status: ['inactive'] }), count({ role: ['admin'] })])
      .subscribe({ next: ([total, active, inactive, admins]) => this.summary.set({ total, active, inactive, admins }), error: () => undefined });
  }

  async goTo(target: number): Promise<void> {
    const seq = ++this.seq;
    this.loading.set(true);
    try {
      let index = target;
      while (this.cursors.length <= index) { // learn the cursors of the pages in between
        const last = this.cursors.length - 1;
        const p = await firstValueFrom(this.api.list(this.query(this.cursors[last])));
        if (seq !== this.seq) return;
        if (!p.nextCursor) { index = last; break; }
        this.cursors.push(p.nextCursor);
      }
      const page = await firstValueFrom(this.api.list(this.query(this.cursors[index])));
      if (seq !== this.seq) return;
      if (page.items.length === 0 && index > 0) return this.goTo(index - 1); // the last row of a page was deleted
      this.items.set(page.items);
      this.total.set(page.total);
      this.pageIndex.set(index);
      this.failed.set(false);
      this.loading.set(false);
    } catch {
      if (seq === this.seq) { this.failed.set(true); this.loading.set(false); }
    }
  }

  private query(cursor?: string): UserQuery {
    return { q: this.q(), role: this.roles(), status: this.statuses(), cursor, limit: this.pageSize };
  }
}
