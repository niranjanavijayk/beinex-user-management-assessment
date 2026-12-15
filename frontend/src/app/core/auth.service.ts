import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, map, of, tap } from 'rxjs';
import { AuthResponse, RegisterRequest, Role, User } from './models';

const KEY = 'beinex.token';

/**
 * The ONLY place that knows about the token and the signed-in user's role.
 * Components and guards ask this service (isAuthenticated, hasRole, canManage…), never storage.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly token = signal<string | null>(this.readToken());
  readonly user = signal<User | null>(null);

  readonly isAuthenticated = computed(() => this.token() !== null);
  readonly role = computed<Role | null>(() => this.user()?.role ?? null);
  readonly isAdmin = computed(() => this.role() === 'admin');
  readonly canManage = computed(() => this.role() === 'admin' || this.role() === 'manager');

  hasRole(roles: readonly Role[]): boolean {
    const r = this.role();
    return r !== null && roles.includes(r);
  }

  /** For the auth interceptor only. */
  accessToken(): string | null { return this.token(); }

  login(email: string, password: string, remember: boolean): Observable<User> {
    return this.http.post<AuthResponse>('/api/v1/auth/login', { email, password }).pipe(
      tap((r) => this.start(r, remember)), map((r) => r.user));
  }

  register(body: RegisterRequest): Observable<User> {
    return this.http.post<AuthResponse>('/api/v1/auth/register', body).pipe(
      tap((r) => this.start(r, true)), map((r) => r.user));
  }

  logout(): void {
    const wasIn = this.isAuthenticated();
    const done = () => { this.clearSession(); void this.router.navigate(['/login']); };
    if (!wasIn) return done();
    this.http.post<void>('/api/v1/auth/logout', {}).pipe(catchError(() => of(null))).subscribe(done);
  }

  /** Runs once at start-up: if a token is stored, load the user behind it. */
  restore(): Promise<void> {
    if (!this.token()) return Promise.resolve();
    return firstValueFrom(
      this.http.get<User>('/api/v1/auth/me').pipe(
        tap((u) => this.user.set(u)),
        map(() => undefined),
        catchError(() => { this.clearSession(); return of(undefined); }),
      ),
    );
  }

  refreshUser(u: User): void { if (u.object_id === this.user()?.object_id) this.user.set(u); }

  clearSession(): void {
    this.token.set(null);
    this.user.set(null);
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
  }

  private start(r: AuthResponse, remember: boolean): void {
    this.token.set(r.token);
    this.user.set(r.user);
    try {
      (remember ? localStorage : sessionStorage).setItem(KEY, r.token);
      (remember ? sessionStorage : localStorage).removeItem(KEY);
    } catch { /* storage blocked: session lives in memory only */ }
  }

  private readToken(): string | null {
    try { return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY); } catch { return null; }
  }
}
