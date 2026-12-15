import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { lastValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { apiError, statusOf } from '../../core/api-error';
import { DEPARTMENTS } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import { applyServerErrors, departmentV, emailV, errorText, matchesV, passwordStrength, passwordV, personNameV, phoneV, requiredTrue } from '../../core/validators';
import { PhotoUploadComponent } from '../../shared/photo-upload.component';

type K = 'first_name' | 'last_name' | 'email' | 'phone' | 'department' | 'password' | 'confirm' | 'terms';

@Component({
  selector: 'app-register',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, PhotoUploadComponent],
  template: `
    <div class="auth auth--solo">
      <section class="auth__main">
        <div class="auth__card auth__card--wide">
          <div class="brand brand--logo-panel"><img class="brand__logo" src="/assets/beinex-ai-colorlogo.svg" alt="Beinex.ai" /></div>
          <h1 class="auth__title">Create account</h1>
          <p class="auth__sub">Already have an account? <a class="link" routerLink="/login">Sign in</a></p>

          @if (failure(); as f) { <div class="banner banner--error" role="alert">{{ f }}</div> }

          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="field">
              <span class="field__label">Profile photo <span class="field__hint">(optional)</span></span>
              <app-photo-upload [name]="fullName()" (fileChange)="photo.set($event)" />
            </div>

            <div class="form__row">
              <div class="field" [class.field--invalid]="bad('first_name')">
                <label class="field__label" for="first_name">First name <abbr title="required">*</abbr></label>
                <input id="first_name" class="field__input field__input--lg" formControlName="first_name" autocomplete="given-name" />
                @if (bad('first_name')) { <p class="field__error" role="alert">{{ err('first_name') }}</p> }
              </div>
              <div class="field" [class.field--invalid]="bad('last_name')">
                <label class="field__label" for="last_name">Last name <abbr title="required">*</abbr></label>
                <input id="last_name" class="field__input field__input--lg" formControlName="last_name" autocomplete="family-name" />
                @if (bad('last_name')) { <p class="field__error" role="alert">{{ err('last_name') }}</p> }
              </div>
            </div>

            <div class="field" [class.field--invalid]="bad('email')">
              <label class="field__label" for="email">Work email <abbr title="required">*</abbr></label>
              <input id="email" class="field__input field__input--lg" type="email" formControlName="email" autocomplete="email" />
              @if (bad('email')) {
                <p class="field__error" role="alert">{{ err('email') }}
                  @if (taken()) { <a class="link" routerLink="/login">Sign in instead?</a> }</p>
              }
            </div>

            <div class="form__row">
              <div class="field" [class.field--invalid]="bad('phone')">
                <label class="field__label" for="phone">Phone</label>
                <input id="phone" class="field__input field__input--lg" formControlName="phone" placeholder="+971 50 123 4567" autocomplete="tel" />
                @if (bad('phone')) { <p class="field__error" role="alert">{{ err('phone') }}</p> }
              </div>
              <div class="field">
                <label class="field__label" for="department">Department</label>
                <select id="department" class="field__input field__input--lg field__input--select" formControlName="department">
                  <option value="">Select…</option>
                  @for (d of departments; track d) { <option [value]="d">{{ d }}</option> }
                </select>
              </div>
            </div>

            <div class="field" [class.field--invalid]="bad('password')">
              <label class="field__label" for="password">Password <abbr title="required">*</abbr></label>
              <input id="password" class="field__input field__input--lg" type="password" formControlName="password" autocomplete="new-password" />
              @if (bad('password')) { <p class="field__error" role="alert">{{ err('password') }}</p> }
              <div class="meter" [attr.data-level]="strength().label.toLowerCase()" aria-live="polite">
                <div class="meter__bars">@for (i of [1,2,3,4]; track i) { <span class="meter__bar" [class.meter__bar--on]="i <= strength().score"></span> }</div>
                <span class="meter__text"><strong>{{ strength().label === 'Empty' ? '' : strength().label + ' · ' }}</strong>{{ strength().hint }}</span>
              </div>
            </div>

            <div class="field" [class.field--invalid]="bad('confirm')">
              <label class="field__label" for="confirm">Confirm password <abbr title="required">*</abbr></label>
              <input id="confirm" class="field__input field__input--lg" type="password" formControlName="confirm" autocomplete="new-password" />
              @if (bad('confirm')) { <p class="field__error" role="alert">{{ err('confirm') }}</p> }
            </div>

            <div class="field" [class.field--invalid]="bad('terms')">
              <label class="check"><input type="checkbox" formControlName="terms" /> <span>I agree to the <a class="link" href="#" (click)="$event.preventDefault()">Terms</a> and <a class="link" href="#" (click)="$event.preventDefault()">Privacy Policy</a></span></label>
              @if (bad('terms')) { <p class="field__error" role="alert">{{ err('terms') }}</p> }
            </div>

            <button type="submit" class="btn btn--primary btn--lg btn--block" [disabled]="busy()">{{ busy() ? 'Creating account…' : 'Create account' }}</button>
          </form>
        </div>
      </section>
    </div>
  `,
})
export class RegisterComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly api = inject(UserService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly departments = DEPARTMENTS;
  protected readonly form = this.fb.group({
    first_name: ['', personNameV('First name')], last_name: ['', personNameV('Last name')],
    email: ['', emailV], phone: ['', phoneV], department: ['', departmentV],
    password: ['', passwordV], confirm: ['', matchesV('password')], terms: [false, requiredTrue],
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly strength = computed(() => passwordStrength(this.value().password ?? ''));
  protected readonly fullName = computed(() => `${this.value().first_name ?? ''} ${this.value().last_name ?? ''}`.trim());
  protected readonly photo = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly taken = computed(() => (this.value().email, !!this.form.controls.email.getError('server')?.includes('already exists')));

  constructor() {
    // "Confirm" must be re-checked when the password changes.
    this.form.controls.password.valueChanges.subscribe(() => this.form.controls.confirm.updateValueAndValidity());
  }

  protected bad(k: K): boolean { const c = this.form.controls[k]; return c.invalid && c.touched; }
  protected err(k: K): string | null { return errorText(this.form.controls[k]); }

  protected submit(): void {
    this.failure.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.auth.register({ full_name: `${v.first_name.trim()} ${v.last_name.trim()}`, email: v.email.trim(), password: v.password, phone: v.phone.trim(), department: v.department }).subscribe({
      next: async (user) => {
        const file = this.photo();
        if (file) { // the account exists and the token is set, so the photo can be uploaded now
          try { const done = await lastValueFrom(this.api.uploadAvatar(user.object_id, file)); if (done.type === 4 && done.body) this.auth.refreshUser(done.body); }
          catch (e) { this.toast.error(`Account created, but the photo was not uploaded: ${apiError(e)?.message ?? 'upload error'}`); }
        }
        this.toast.success(`Welcome to Beinex, ${v.first_name.trim()}!`);
        void this.router.navigateByUrl('/users');
      },
      error: (e) => {
        this.busy.set(false);
        if (!applyServerErrors(this.form, e, { full_name: 'first_name' })) {
          this.failure.set(statusOf(e) === 429 ? (apiError(e)?.message ?? 'Too many attempts.') : (apiError(e)?.message ?? 'Could not create the account.'));
        }
      },
    });
  }
}
