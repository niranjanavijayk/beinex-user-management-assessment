import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { User } from '../../core/models';
import { relativeTime } from '../../core/time';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import { SidePanelComponent } from '../../shared/side-panel.component';
import { UserAvatarComponent } from '../../shared/user-avatar.component';

@Component({
  selector: 'app-user-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SidePanelComponent, UserAvatarComponent, RouterLink],
  template: `
    <app-side-panel title="User details" subtitle="Read only" (closed)="close()">
      @if (user(); as u) {
        <div class="profile">
          <app-user-avatar [name]="u.full_name" [url]="u.avatar_url" [size]="64" />
          <div>
            <h3 class="profile__name">{{ u.full_name }}</h3>
            <div class="profile__tags"><span class="chip chip--{{ u.role }}">{{ cap(u.role) }}</span> <span class="status status--{{ u.status }}">{{ cap(u.status) }}</span></div>
          </div>
        </div>
        <dl class="facts">
          <dt>Email</dt><dd>{{ u.email }}</dd>
          <dt>Phone</dt><dd>{{ u.phone || '–' }}</dd>
          <dt>Department</dt><dd>{{ u.department || '–' }}</dd>
          <dt>Member since</dt><dd>{{ date(u.created_at) }}</dd>
          <dt>Last updated</dt><dd>{{ rel(u.updated_at) }}</dd>
        </dl>
        <h4 class="facts__title">Recent activity</h4>
        <ul class="activity">
          <li><span>Signed in</span><span>{{ rel(u.last_active_at) }}</span></li>
          <li><span>Profile updated</span><span>{{ rel(u.updated_at) }}</span></li>
          <li><span>Account created</span><span>{{ shortDate(u.created_at) }}</span></li>
        </ul>
        @if (auth.canManage()) {
          <div class="panel__foot" panelFooter><a class="btn btn--primary" [routerLink]="['/users', u.object_id, 'edit']">Edit user</a></div>
        }
      } @else {
        <p class="state">Loading…</p>
      }
    </app-side-panel>
  `,
})
export class UserDetailsComponent implements OnInit {
  readonly id = input.required<string>();
  protected readonly auth = inject(AuthService);
  private readonly api = inject(UserService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly user = signal<User | null>(null);
  protected cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  protected rel = (s: string | null) => relativeTime(s);
  protected date = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  protected shortDate = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  ngOnInit(): void {
    this.api.get(this.id()).subscribe({
      next: (v) => this.user.set(v.user),
      error: () => { this.toast.error('That user could not be found.'); this.close(); },
    });
  }
  protected close(): void { void this.router.navigate(['/users']); }
}
