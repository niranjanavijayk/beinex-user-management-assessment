import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-forbidden',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `<section class="empty"><h1 class="empty__title">403 · No access</h1>
    <p class="empty__text">Your role does not allow you to open that page.</p>
    <a class="btn btn--primary" routerLink="/users">Back to users</a></section>`,
})
export class ForbiddenComponent {}

@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `<section class="empty empty--page"><h1 class="empty__title">404 · Page not found</h1>
    <p class="empty__text">That address does not exist.</p>
    <a class="btn btn--primary" routerLink="/users">Go to users</a></section>`,
})
export class NotFoundComponent {}
