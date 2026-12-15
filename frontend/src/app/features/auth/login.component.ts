import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { apiError, statusOf } from '../../core/api-error';
import { applyServerErrors, emailV, errorText } from '../../core/validators';
import { Validators } from '@angular/forms';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth">
      <aside class="auth__brand">
        <div class="brand brand--lg"><img class="brand__logo" src="/assets/beinex-ai-colorlogo.svg" alt="Beinex.ai" /></div>
        <div class="auth__pitch">
          <h1 class="auth__headline">Welcome back to Beinex</h1>
          <p class="auth__lead">Sign in to manage your team, review activity and keep every record up to date.</p>
          <ul class="ticks"><li>One account for every Beinex workspace</li><li>Role-based access for admins and managers</li><li>Secure sign-in with Microsoft</li></ul>
        </div>
        <p class="auth__legal">© 2026 Beinex. All rights reserved.</p>
      </aside>

      <section class="auth__main">
        <div class="auth__card">
          <h2 class="auth__title">Sign in</h2>
          <p class="auth__sub">Enter your work email and password.</p>

          @if (failure(); as f) { <div class="banner banner--error" role="alert"><span aria-hidden="true">⚠</span> {{ f }}</div> }

          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="field" [class.field--invalid]="bad('email')">
              <label class="field__label" for="email">Work email</label>
              <input id="email" class="field__input field__input--lg" type="email" formControlName="email" autocomplete="username" [attr.aria-invalid]="bad('email')" />
              @if (bad('email')) { <p class="field__error" role="alert">{{ err('email') }}</p> }
            </div>

            <div class="field" [class.field--invalid]="bad('password')">
              <label class="field__label" for="password">Password</label>
              <div class="field__wrap">
                <input #pw id="password" class="field__input field__input--lg" [type]="show() ? 'text' : 'password'" formControlName="password" placeholder="Password" autocomplete="current-password" [attr.aria-invalid]="bad('password')" />
                <button type="button" class="field__toggle" (click)="show.set(!show())" [attr.aria-pressed]="show()">{{ show() ? 'Hide' : 'Show' }}</button>
              </div>
              @if (bad('password')) { <p class="field__error" role="alert">{{ err('password') }}</p> }
            </div>

            <div class="auth__row">
              <label class="check"><input type="checkbox" formControlName="remember" /> <span>Remember me</span></label>
              <a class="link" href="#" (click)="$event.preventDefault()">Forgot password?</a>
            </div>

            <button type="submit" class="btn btn--primary btn--lg btn--block" [disabled]="busy()">{{ busy() ? 'Signing in…' : 'Sign in' }}</button>
          </form>

          <div class="divider"><span>or</span></div>
          <button type="button" class="btn btn--secondary btn--lg btn--block" disabled title="Microsoft sign-in is not configured in this project">
            <span class="ms" aria-hidden="true"><i></i><i></i><i></i><i></i></span> Sign in with Microsoft
          </button>
          <p class="auth__foot">New to Beinex? <a class="link" routerLink="/register">Create an account</a></p>
        </div>
      </section>
    </div>
  `,
})
export class LoginComponent {
  readonly returnUrl = input<string>(); // from ?returnUrl=…
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly pw = viewChild<ElementRef<HTMLInputElement>>('pw');

  protected readonly form = this.fb.group({
    email: ['', emailV], password: ['', Validators.required], remember: [true],
  });
  protected readonly busy = signal(false);
  protected readonly show = signal(false);
  protected readonly failure = signal<string | null>(null);

  protected bad(k: 'email' | 'password'): boolean { const c = this.form.controls[k]; return c.invalid && c.touched; }
  protected err(k: 'email' | 'password'): string | null {
    return errorText(this.form.controls[k]) ?? (k === 'password' ? 'Password is required.' : null);
  }

  protected submit(): void {
    this.failure.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const { email, password, remember } = this.form.getRawValue();
    this.busy.set(true);
    this.auth.login(email.trim(), password, remember).subscribe({
      next: () => {
        const target = this.returnUrl();
        // Only follow in-app paths: never an absolute URL from the query string.
        void this.router.navigateByUrl(target && target.startsWith('/') && !target.startsWith('//') ? target : '/users');
      },
      error: (e) => {
        this.busy.set(false);
        if (applyServerErrors(this.form, e)) return;
        // One message for a wrong email and a wrong password; the password is cleared and focused.
        this.failure.set(statusOf(e) === 401 ? 'Email or password is incorrect. Try again or reset your password.' : (apiError(e)?.message ?? 'Could not sign in. Please try again.'));
        this.form.controls.password.reset('');
        setTimeout(() => this.pw()?.nativeElement.focus());
      },
    });
  }
}
