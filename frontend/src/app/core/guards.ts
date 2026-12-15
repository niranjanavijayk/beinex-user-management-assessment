import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, CanMatchFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { ConfirmService } from './confirm.service';
import { Role } from './models';

/** Signed out → /login?returnUrl=…  (the login page sends the user back afterwards). */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isAuthenticated() || inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** /login and /register are for guests: signed in → /users. */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() ? inject(Router).createUrlTree(['/users']) : true;

/** Reads route.data.roles; wrong role → /forbidden. */
export const roleGuard: CanMatchFn = (route) => {
  const auth = inject(AuthService);
  // Signed out: let the parent authGuard redirect to /login?returnUrl=<the page they wanted>.
  if (!auth.isAuthenticated()) return true;
  const roles = (route.data?.['roles'] ?? []) as Role[];
  return auth.hasRole(roles) || inject(Router).createUrlTree(['/forbidden']);
};

export interface HasUnsavedChanges { hasUnsavedChanges(): boolean; }

/** Leaving a changed form asks "Discard changes?". */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) =>
  !component.hasUnsavedChanges() ||
  inject(ConfirmService).ask({
    title: 'Discard changes?',
    message: 'You have unsaved changes. If you leave now they will be lost.',
    confirmLabel: 'Discard',
    danger: true,
  });
