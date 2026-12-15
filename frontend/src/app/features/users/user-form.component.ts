import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { lastValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { apiError, messageOf, statusOf } from '../../core/api-error';
import { HasUnsavedChanges } from '../../core/guards';
import { DEPARTMENTS, ROLES, Role, User, UserInput } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import { applyServerErrors, departmentV, emailV, errorText, fullNameV, phoneV } from '../../core/validators';
import { PhotoUploadComponent } from '../../shared/photo-upload.component';
import { SidePanelComponent } from '../../shared/side-panel.component';
import { UsersStore } from './users.store';

type FormValue = { full_name: string; email: string; phone: string; department: string; role: Role; active: boolean };

/** Add user (POST) and Edit user (PUT) share this panel; the route decides which one it is. */
@Component({
  selector: 'app-user-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SidePanelComponent, PhotoUploadComponent],
  template: `
    <app-side-panel [title]="isEdit() ? 'Edit user' : 'Add user'"
        [subtitle]="isEdit() ? (loaded() ? loaded()!.full_name + ' · version ' + version() : 'Loading…') : 'New users get an email to set their password.'"
        (closed)="close()">

      @if (conflict()) {
        <div class="banner banner--error" role="alert">
          <strong>Someone else changed this user a moment ago.</strong>
          <p>Your changes were not saved. Reload the latest version — your edits will be kept so you can apply them again.</p>
          <button type="button" class="btn btn--secondary btn--sm" (click)="reloadLatest()">Reload latest version</button>
        </div>
      }
      @if (formError(); as m) { <div class="banner banner--error" role="alert">{{ m }}</div> }

      <form id="user-form" class="form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <span class="field__label">Profile photo <span class="field__hint">(optional)</span></span>
          <app-photo-upload [userId]="isEdit() ? id()! : null" [avatarUrl]="loaded()?.avatar_url ?? ''" [name]="form.controls.full_name.value"
              (fileChange)="pendingFile.set($event)" (uploaded)="photoSaved($event)" (removed)="photoRemoved()" />
        </div>

        <div class="field" [class.field--changed]="changed('full_name')" [class.field--invalid]="bad('full_name')">
          <label class="field__label" for="full_name">Full name <abbr title="required">*</abbr>@if (changed('full_name')) { <em class="field__tag">Changed</em> }</label>
          <input id="full_name" class="field__input" formControlName="full_name" autocomplete="off" [attr.aria-invalid]="bad('full_name')" />
          @if (bad('full_name')) { <p class="field__error" role="alert">{{ err('full_name') }}</p> }
        </div>

        <div class="field" [class.field--changed]="changed('email')" [class.field--invalid]="bad('email')">
          <label class="field__label" for="email">Work email <abbr title="required">*</abbr>@if (changed('email')) { <em class="field__tag">Changed</em> }</label>
          <input id="email" class="field__input" type="email" formControlName="email" autocomplete="off" [attr.aria-invalid]="bad('email')" />
          @if (bad('email')) { <p class="field__error" role="alert">{{ err('email') }}</p> }
        </div>

        <div class="form__row">
          <div class="field" [class.field--changed]="changed('phone')" [class.field--invalid]="bad('phone')">
            <label class="field__label" for="phone">Phone @if (changed('phone')) { <em class="field__tag">Changed</em> }</label>
            <input id="phone" class="field__input" formControlName="phone" placeholder="+971 …" />
            @if (bad('phone')) { <p class="field__error" role="alert">{{ err('phone') }}</p> }
          </div>
          <div class="field" [class.field--changed]="changed('department')" [class.field--invalid]="bad('department')">
            <label class="field__label" for="department">Department @if (changed('department')) { <em class="field__tag">Changed</em> }</label>
            <select id="department" class="field__input field__input--select" formControlName="department">
              <option value="">Select…</option>
              @for (d of departments(); track d) { <option [value]="d">{{ d }}</option> }
            </select>
            @if (bad('department')) { <p class="field__error" role="alert">{{ err('department') }}</p> }
          </div>
        </div>

        <div class="field" [class.field--changed]="changed('role')" [class.field--invalid]="bad('role')">
          <span class="field__label" id="role-label">Role <abbr title="required">*</abbr>@if (changed('role')) { <em class="field__tag">Changed</em> }</span>
          <div class="segmented" role="radiogroup" aria-labelledby="role-label">
            @for (r of roles; track r) {
              <button type="button" role="radio" class="segmented__opt" [class.segmented__opt--on]="form.controls.role.value === r"
                      [attr.aria-checked]="form.controls.role.value === r" (click)="setRole(r)">{{ r[0].toUpperCase() + r.slice(1) }}</button>
            }
          </div>
          @if (bad('role')) { <p class="field__error" role="alert">{{ err('role') }}</p> }
        </div>

        <div class="field" [class.field--changed]="changed('active')">
          <span class="field__label">Status @if (changed('active')) { <em class="field__tag">Changed</em> }</span>
          <label class="check"><input type="checkbox" formControlName="active" /> <span>{{ form.controls.active.value ? 'Active — can sign in' : 'Inactive — cannot sign in' }}</span></label>
        </div>
      </form>

      <div class="panel__foot" panelFooter>
        <button type="button" class="btn btn--secondary" (click)="close()">Cancel</button>
        <button type="submit" form="user-form" class="btn btn--primary" [disabled]="busy() || (isEdit() && !loaded())">{{ busy() ? (isEdit() ? 'Saving…' : 'Adding…') : (isEdit() ? 'Save changes' : 'Add user') }}</button>
      </div>
    </app-side-panel>
  `,
})
export class UserFormComponent implements OnInit, HasUnsavedChanges {
  readonly id = input<string>(); // bound from the route (:id/edit); undefined on /users/new
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(UserService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly store = inject(UsersStore);
  private readonly auth = inject(AuthService);

  protected readonly roles = ROLES;
  protected readonly form = this.fb.group({
    full_name: ['', fullNameV], email: ['', emailV], phone: ['', phoneV], department: ['', departmentV],
    role: ['member' as Role], active: [true],
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() as FormValue });

  protected readonly isEdit = computed(() => !!this.id());
  protected readonly loaded = signal<User | null>(null);
  protected readonly version = signal(0);
  protected readonly busy = signal(false);
  protected readonly conflict = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly pendingFile = signal<File | null>(null);
  private readonly baseline = signal<FormValue | null>(null);
  private etag = '';
  private saved = false;

  protected readonly departments = computed(() => {
    const cur = this.loaded()?.department;
    return cur && !(DEPARTMENTS as readonly string[]).includes(cur) ? [...DEPARTMENTS, cur] : DEPARTMENTS;
  });

  ngOnInit(): void {
    const id = this.id();
    if (!id) return;
    this.api.get(id).subscribe({
      next: ({ user, etag }) => { this.etag = etag; this.apply(user); this.form.reset(this.toForm(user)); },
      error: () => { this.toast.error('That user could not be found.'); this.saved = true; void this.router.navigate(['/users']); },
    });
  }

  private toForm = (u: User): FormValue => ({ full_name: u.full_name, email: u.email, phone: u.phone, department: u.department, role: u.role, active: u.status === 'active' });
  private apply(u: User): void { this.loaded.set(u); this.version.set(u.version); this.baseline.set(this.toForm(u)); }

  protected changed(k: keyof FormValue): boolean {
    const b = this.baseline();
    const v = this.value() as FormValue;
    if (!b || !this.isEdit()) return false;
    const norm = (x: unknown) => (typeof x === 'string' ? x.trim() : x);
    return norm(v[k]) !== norm(b[k]);
  }
  private anyChanged(): boolean { return (['full_name', 'email', 'phone', 'department', 'role', 'active'] as const).some((k) => this.changed(k)); }
  protected bad(k: keyof FormValue): boolean { const c = this.form.get(k)!; return c.invalid && c.touched; }
  protected err(k: keyof FormValue): string | null { return errorText(this.form.get(k)); }
  protected setRole(r: Role): void { this.form.controls.role.setValue(r); this.form.controls.role.markAsDirty(); }

  hasUnsavedChanges(): boolean {
    if (this.saved) return false;
    return this.isEdit() ? this.anyChanged() : this.form.dirty || !!this.pendingFile();
  }

  protected close(): void { void this.router.navigate(['/users']); } // unsavedChangesGuard asks first
  private leave(): void { this.saved = true; void this.router.navigate(['/users']); }

  protected photoSaved(u: User): void { this.loaded.update((l) => (l ? { ...l, avatar_url: u.avatar_url } : l)); this.auth.refreshUser(u); this.toast.success('Photo updated.'); void this.store.refresh(); }
  protected photoRemoved(): void { this.loaded.update((l) => (l ? { ...l, avatar_url: '' } : l)); this.toast.success('Photo removed.'); void this.store.refresh(); }

  protected reloadLatest(): void {
    this.api.get(this.id()!).subscribe(({ user, etag }) => {
      // Fields the user did NOT touch take the latest server value; fields they edited keep their edit.
      const latest = this.toForm(user);
      for (const k of ['full_name', 'email', 'phone', 'department', 'role', 'active'] as const) {
        if (!this.changed(k)) this.form.controls[k].setValue(latest[k] as never, { emitEvent: true });
      }
      this.etag = etag; this.apply(user); this.conflict.set(false);
    });
  }

  private body(): UserInput {
    const v = this.form.getRawValue();
    return { full_name: v.full_name.trim(), email: v.email.trim().toLowerCase(), phone: v.phone.trim(), department: v.department, role: v.role, status: v.active ? 'active' : 'inactive' };
  }

  protected submit(): void {
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    const fail = (e: unknown) => {
      this.busy.set(false);
      if (statusOf(e) === 412) return this.conflict.set(true);
      if (!applyServerErrors(this.form, e) && statusOf(e) !== 403 && statusOf(e) < 500 && statusOf(e) !== 0) this.formError.set(messageOf(e));
    };
    const id = this.id();
    if (id) {
      this.api.replace(id, this.body(), this.etag).subscribe({
        next: ({ user }) => { this.auth.refreshUser(user); this.toast.success(`${user.full_name} was updated.`); void this.store.refresh(); this.leave(); },
        error: fail,
      });
    } else {
      this.api.create(this.body()).subscribe({
        next: async (user) => {
          const file = this.pendingFile();
          if (file) {
            try { await lastValueFrom(this.api.uploadAvatar(user.object_id, file)); }
            catch (e) { this.toast.error(`${user.full_name} was added, but the photo failed: ${apiError(e)?.message ?? 'upload error'}`); }
          }
          this.toast.success(`${user.full_name} was added.`);
          void this.store.reloadAll();
          this.leave();
        },
        error: fail,
      });
    }
  }
}
