import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ConfirmService } from '../../core/confirm.service';
import { messageOf, statusOf } from '../../core/api-error';
import { ROLES, Role, STATUSES, Status, User } from '../../core/models';
import { relativeTime } from '../../core/time';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import { MultiSelectComponent, Option } from '../../shared/multi-select.component';
import { UserAvatarComponent } from '../../shared/user-avatar.component';
import { UsersStore } from './users.store';

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

@Component({
  selector: 'app-users-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterOutlet, MultiSelectComponent, UserAvatarComponent],
  host: { '(document:click)': 'menuId.set(null)' },
  template: `
    <div class="page__head">
      <div>
        <p class="crumb">Administration / Users</p>
        <h1 class="page__title">Users</h1>
      </div>
      <div class="page__actions">
        <button type="button" class="btn btn--secondary" (click)="exportCsv()" [disabled]="!store.items().length">Export CSV</button>
        @if (auth.canManage()) {
          <a class="btn btn--primary" routerLink="/users/new">+ Add user</a>
        }
      </div>
    </div>

    <section class="summary" aria-label="Summary">
      @for (c of cards(); track c.label) {
        <div class="summary__card"><span class="summary__label">{{ c.label }}</span><strong class="summary__value">{{ c.value ?? '–' }}</strong></div>
      }
    </section>

    <section class="card">
      <div class="toolbar">
        <label class="search">
          <span class="visually-hidden">Search name, email or department</span>
          <span class="search__icon" aria-hidden="true">⌕</span>
          <input class="search__input" type="search" placeholder="Search name, email or department"
                 [value]="store.q()" (input)="onSearch($any($event.target).value)" />
        </label>
        <app-multi-select ariaLabel="Filter by role" allLabel="All roles" [options]="roleOptions" [selected]="store.roles()" (changed)="store.setRoles($any($event))" />
        <app-multi-select ariaLabel="Filter by status" allLabel="All statuses" [options]="statusOptions" [selected]="store.statuses()" (changed)="store.setStatuses($any($event))" />
        @if (store.hasFilters()) { <button type="button" class="link-btn" (click)="clear()">Clear</button> }
        <span class="toolbar__count">{{ store.total() }} {{ store.total() === 1 ? 'user' : 'users' }}</span>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>User</th><th>Department</th><th>Role</th><th>Status</th><th>Last active</th><th class="table__menu"><span class="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            @for (u of store.items(); track u.object_id) {
              <tr class="table__row" tabindex="0" (click)="open(u)" (keydown.enter)="open(u)">
                <td>
                  <div class="person">
                    <app-user-avatar [name]="u.full_name" [url]="u.avatar_url" [size]="36" />
                    <div><div class="person__name">{{ u.full_name }}</div><div class="person__email">{{ u.email }}</div></div>
                  </div>
                </td>
                <td>{{ u.department || '–' }}</td>
                <td><span class="chip chip--{{ u.role }}">{{ cap(u.role) }}</span></td>
                <td><span class="status status--{{ u.status }}">{{ cap(u.status) }}</span></td>
                <td>{{ rel(u.last_active_at) }}</td>
                <td class="table__menu" (click)="$event.stopPropagation()">
                  <button type="button" class="icon-btn" [attr.aria-label]="'Actions for ' + u.full_name" aria-haspopup="menu"
                          [attr.aria-expanded]="menuId() === u.object_id" (click)="toggleMenu(u.object_id, $event)">⋯</button>
                  @if (menuId() === u.object_id) {
                    <div class="menu" role="menu">
                      <button type="button" class="menu__item" role="menuitem" (click)="open(u)">View profile</button>
                      @if (auth.canManage()) {
                        <button type="button" class="menu__item" role="menuitem" (click)="edit(u)">Edit user</button>
                        <button type="button" class="menu__item" role="menuitem" (click)="toggleStatus(u)">{{ u.status === 'active' ? 'Deactivate' : 'Activate' }}</button>
                      }
                      @if (auth.isAdmin()) {
                        <button type="button" class="menu__item menu__item--danger" role="menuitem" (click)="askDelete(u)">Delete user</button>
                      }
                    </div>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>

        @if (store.loading() && !store.items().length) {
          <p class="state">Loading users…</p>
        } @else if (store.failed()) {
          <div class="empty"><p class="empty__title">Could not load users</p><button type="button" class="btn btn--secondary" (click)="store.refresh()">Try again</button></div>
        } @else if (!store.items().length) {
          <div class="empty">
            <span class="empty__icon" aria-hidden="true">⌕</span>
            @if (store.hasFilters()) {
              <p class="empty__title">{{ store.q().trim() ? 'No users match “' + store.q().trim() + '”' : 'No users match these filters' }}</p>
              <p class="empty__text">Check the spelling or clear the filters.</p>
              <button type="button" class="btn btn--secondary" (click)="clear()">Clear filters</button>
            } @else {
              <p class="empty__title">No users yet</p>
              @if (auth.canManage()) { <a class="btn btn--primary" routerLink="/users/new">+ Add user</a> }
            }
          </div>
        }
      </div>

      @if (store.total() > 0) {
        <nav class="pager" aria-label="Pagination">
          <span class="pager__info">Showing {{ store.from() }}–{{ store.to() }} of {{ store.total() }}</span>
          <div class="pager__pages">
            <button type="button" class="pager__btn" aria-label="Previous page" [disabled]="store.pageIndex() === 0" (click)="store.goTo(store.pageIndex() - 1)">‹</button>
            @for (p of store.pages(); track p) {
              <button type="button" class="pager__btn" [class.pager__btn--active]="p === store.pageIndex()"
                      [attr.aria-current]="p === store.pageIndex() ? 'page' : null" (click)="store.goTo(p)">{{ p + 1 }}</button>
            }
            <button type="button" class="pager__btn" aria-label="Next page" [disabled]="store.pageIndex() >= store.pageCount() - 1" (click)="store.goTo(store.pageIndex() + 1)">›</button>
          </div>
        </nav>
      }
    </section>

    <router-outlet />
  `,
})
export class UsersPageComponent implements OnInit, OnDestroy {
  protected readonly store = inject(UsersStore);
  protected readonly auth = inject(AuthService);
  private readonly api = inject(UserService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly menuId = signal<string | null>(null);
  protected readonly roleOptions: Option[] = ROLES.map((r: Role) => ({ value: r, label: cap(r) }));
  protected readonly statusOptions: Option[] = STATUSES.map((s: Status) => ({ value: s, label: cap(s) }));
  protected readonly cap = cap;
  protected rel = (iso: string | null) => relativeTime(iso);
  private timer?: ReturnType<typeof setTimeout>;

  protected cards = () => {
    const s = this.store.summary();
    return [
      { label: 'TOTAL USERS', value: s?.total }, { label: 'ACTIVE', value: s?.active },
      { label: 'INACTIVE', value: s?.inactive }, { label: 'ADMINS', value: s?.admins },
    ];
  };

  ngOnInit(): void { void this.store.restart(); this.store.loadSummary(); }
  ngOnDestroy(): void { clearTimeout(this.timer); }

  protected onSearch(v: string): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.store.setSearch(v), 300); }
  protected clear(): void { clearTimeout(this.timer); this.store.clearFilters(); }
  protected toggleMenu(id: string, e: Event): void { e.stopPropagation(); this.menuId.update((c) => (c === id ? null : id)); }
  protected open(u: User): void { this.menuId.set(null); void this.router.navigate(['/users', u.object_id]); }
  protected edit(u: User): void { this.menuId.set(null); void this.router.navigate(['/users', u.object_id, 'edit']); }

  protected toggleStatus(u: User): void {
    this.menuId.set(null);
    const next: Status = u.status === 'active' ? 'inactive' : 'active';
    this.api.patch(u.object_id, { status: next }, this.api.etagOf(u)).subscribe({
      next: () => { this.toast.success(`${u.full_name} was ${next === 'active' ? 'activated' : 'deactivated'}.`); void this.store.refresh(); },
      error: (e) => {
        if ([404, 412].includes(statusOf(e))) { this.toast.error(`${u.full_name} was changed by someone else. The list has been refreshed.`); void this.store.refresh(); }
        else if (statusOf(e) === 422) this.toast.error(messageOf(e));
      },
    });
  }

  protected async askDelete(u: User): Promise<void> {
    this.menuId.set(null);
    const first = u.full_name.split(' ')[0];
    const ok = await this.confirm.ask({
      title: `Delete ${u.full_name}?`,
      message: `${first} will lose access straight away and will be removed from the user list. Their past activity stays in reports.`,
      confirmLabel: 'Delete user', danger: true,
    });
    if (!ok) return;
    this.api.remove(u.object_id).subscribe({
      next: () => {
        this.toast.show(`${u.full_name} was deleted.`, { action: { label: 'Undo', run: () => this.undo(u) } });
        void this.store.refresh();
      },
      error: (e) => { if (statusOf(e) === 404) { this.toast.error('That user no longer exists.'); void this.store.refresh(); } },
    });
  }

  private undo(u: User): void {
    this.api.restore(u.object_id).subscribe({
      next: () => { this.toast.success(`${u.full_name} was restored.`); void this.store.refresh(); },
    });
  }

  protected exportCsv(): void {
    const esc = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const rows = [['Name', 'Email', 'Phone', 'Department', 'Role', 'Status'], ...this.store.items().map((u) => [u.full_name, u.email, u.phone, u.department, u.role, u.status])];
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'users.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
