import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard, unsavedChangesGuard } from './core/guards';
import { UsersStore } from './features/users/users.store';

const MANAGE = ['admin', 'manager'];

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'users' },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent) },
  { path: 'register', canActivate: [guestGuard], loadComponent: () => import('./features/auth/register.component').then((m) => m.RegisterComponent) },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: 'users',
        providers: [UsersStore],
        loadComponent: () => import('./features/users/users-page.component').then((m) => m.UsersPageComponent),
        children: [
          {
            path: 'new', // Add user panel: admin / manager only
            canMatch: [roleGuard], data: { roles: MANAGE },
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/users/user-form.component').then((m) => m.UserFormComponent),
          },
          {
            path: ':id/edit', // Edit user panel: admin / manager only
            canMatch: [roleGuard], data: { roles: MANAGE },
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/users/user-form.component').then((m) => m.UserFormComponent),
          },
          { path: ':id', loadComponent: () => import('./features/users/user-details.component').then((m) => m.UserDetailsComponent) },
        ],
      },
      { path: 'forbidden', loadComponent: () => import('./layout/simple-pages.component').then((m) => m.ForbiddenComponent) },
    ],
  },
  { path: '**', loadComponent: () => import('./layout/simple-pages.component').then((m) => m.NotFoundComponent) },
];
