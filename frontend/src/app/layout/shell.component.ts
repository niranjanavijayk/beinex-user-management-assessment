import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { UserAvatarComponent } from '../shared/user-avatar.component';

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, UserAvatarComponent],
  template: `
    <header class="topbar">
      <a class="brand" routerLink="/users" aria-label="Beinex home"><img class="brand__logo" src="/assets/beinex-ai-colorlogo.svg" alt="" /></a>
      <nav class="topbar__nav" aria-label="Main">
        <span class="topbar__link topbar__link--soon" title="Not part of this assessment">Dashboard</span>
        <a class="topbar__link" routerLink="/users" routerLinkActive="topbar__link--active">Users</a>
        <span class="topbar__link topbar__link--soon" title="Not part of this assessment">Reports</span>
        <span class="topbar__link topbar__link--soon" title="Not part of this assessment">Settings</span>
      </nav>
      @if (auth.user(); as u) {
        <div class="topbar__user">
          <button type="button" class="topbar__me" (click)="menu.set(!menu())" aria-haspopup="menu" [attr.aria-expanded]="menu()">
            <span class="topbar__name">{{ u.full_name }}</span>
            <app-user-avatar [name]="u.full_name" [url]="u.avatar_url" [size]="32" />
          </button>
          @if (menu()) {
            <div class="menu menu--right" role="menu">
              <span class="menu__meta">{{ u.email }} · {{ u.role }}</span>
              <button type="button" class="menu__item" role="menuitem" (click)="auth.logout()">Sign out</button>
            </div>
          }
        </div>
      }
    </header>
    <main class="page"><router-outlet /></main>
  `,
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly menu = signal(false);
}
