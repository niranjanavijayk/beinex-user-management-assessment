import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { LoadingService } from './loading.service';
import { ToastService } from './toast.service';

const isApi = (url: string) => url.startsWith('/api/');
// A wrong password is a 401 the login form must show itself, so these never trigger the global redirect.
const isCredentialCall = (url: string) => /\/auth\/(login|register)$/.test(url);

/** Adds Authorization: Bearer to API requests only (never to other origins). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApi(req.url)) return next(req);
  const token = inject(AuthService).accessToken();
  return next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
};

/** 401 → sign out; 403 / 5xx / offline → toast; 422 (and everything else) reaches the caller. */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && isApi(req.url)) {
        if (err.status === 401 && !isCredentialCall(req.url)) {
          if (auth.isAuthenticated()) toast.error('Your session has ended. Please sign in again.');
          auth.clearSession();
          void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        } else if (err.status === 0) {
          toast.error('Cannot reach the server. Check your connection and try again.');
        } else if (err.status === 403) {
          toast.error('You do not have permission to do that.');
        } else if (err.status >= 500) {
          toast.error('The server had a problem. Please try again in a moment.');
        }
      }
      return throwError(() => err);
    }),
  );
};

/** Drives the top progress bar: on while at least one request is in flight. */
export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};
