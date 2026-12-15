import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, linkedSignal, output, signal } from '@angular/core';
import { apiError } from '../core/api-error';
import { Rejection, checkImage } from '../core/image-check';
import { User } from '../core/models';
import { UserService } from '../core/user.service';
import { UserAvatarComponent } from './user-avatar.component';
import { Subscription } from 'rxjs';

type View = 'empty' | 'dragging' | 'uploading' | 'done' | 'rejected';

/**
 * ONE reusable upload component with the five states of Figure 10.
 *  - with [userId]    → uploads immediately (multipart + progress), used by the Edit panel
 *  - without [userId] → validates and keeps the file; the parent uploads it after the user exists
 *                       (Registration and the Add panel) and listens to (fileChange).
 */
@Component({
  selector: 'app-photo-upload',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UserAvatarComponent],
  template: `
    <div class="photo" [attr.data-state]="view()"
         (dragover)="over($event)" (dragleave)="leave($event)" (drop)="drop($event)">
      @switch (view()) {
        @case ('dragging') {
          <div class="photo__box photo__box--drag"><span class="photo__icon" aria-hidden="true">⇪</span><strong>Drop to upload</strong></div>
        }
        @case ('uploading') {
          <div class="photo__box photo__box--busy">
            @if (preview(); as p) { <img class="avatar photo__avatar" [src]="p" alt="" /> }
            <span class="photo__file">{{ fileName() }}</span>
            <div class="photo__bar" role="progressbar" [attr.aria-valuenow]="progress()" aria-valuemin="0" aria-valuemax="100">
              <div class="photo__bar-fill" [style.width.%]="progress()"></div>
            </div>
            <span class="photo__meta">{{ progress() }}% · <button type="button" class="link-btn" (click)="cancel()">Cancel</button></span>
          </div>
        }
        @case ('done') {
          <div class="photo__box photo__box--done">
            @if (preview(); as p) { <img class="avatar photo__avatar" [src]="p" alt="Selected photo" /> }
            @else { <app-user-avatar [name]="name()" [url]="currentUrl()" [size]="64" /> }
            <span class="photo__meta">{{ doneText() }}</span>
            <button type="button" class="link-btn" (click)="picker.click()">Replace</button>
            <button type="button" class="link-btn link-btn--danger" (click)="remove()" [disabled]="removing()">Remove</button>
          </div>
        }
        @case ('rejected') {
          <button type="button" class="photo__box photo__box--error" (click)="picker.click()">
            <span class="photo__icon" aria-hidden="true">✕</span>
            <strong>{{ rejection()?.title }}</strong>
            <span>{{ rejection()?.hint }}</span>
          </button>
        }
        @default {
          <button type="button" class="photo__box photo__box--empty" (click)="picker.click()">
            <span class="photo__icon" aria-hidden="true">⇪</span>
            <strong>Choose a photo</strong>
            <span>or drag it here</span>
            <small>JPG, PNG, WebP · max 2 MB</small>
          </button>
        }
      }
    </div>
    <input #picker class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" (change)="picked($event, picker)" tabindex="-1" />
  `,
})
export class PhotoUploadComponent {
  private readonly users = inject(UserService);

  /** Set → upload immediately for this user. Unset → deferred mode. */
  readonly userId = input<string | null>(null);
  readonly avatarUrl = input('');
  readonly name = input('');

  readonly fileChange = output<File | null>();
  readonly uploaded = output<User>();
  readonly removed = output<void>();

  protected readonly state = linkedSignal<View>(() => (this.avatarUrl() ? 'done' : 'empty'));
  protected readonly currentUrl = linkedSignal(() => this.avatarUrl());
  protected readonly dragging = signal(false);
  protected readonly view = () => (this.dragging() ? 'dragging' : this.state());
  protected readonly progress = signal(0);
  protected readonly fileName = signal('');
  protected readonly preview = signal<string | null>(null);
  protected readonly rejection = signal<Rejection | null>(null);
  protected readonly removing = signal(false);
  protected readonly doneText = signal('Current photo');

  private sub?: Subscription;
  private before: View = 'empty';

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.sub?.unsubscribe(); this.revoke(); });
  }

  protected over(e: DragEvent): void { e.preventDefault(); this.dragging.set(true); }
  protected leave(e: DragEvent): void {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) this.dragging.set(false);
  }
  protected drop(e: DragEvent): void {
    e.preventDefault();
    this.dragging.set(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) void this.handle(f);
  }
  protected picked(e: Event, input: HTMLInputElement): void {
    const f = (e.target as HTMLInputElement).files?.[0];
    input.value = ''; // allow choosing the same file again
    if (f) void this.handle(f);
  }

  private async handle(file: File): Promise<void> {
    this.before = this.state() === 'rejected' ? this.before : this.state();
    const problem = await checkImage(file);
    if (problem) return this.reject(problem);
    this.revoke();
    this.preview.set(URL.createObjectURL(file));
    this.fileName.set(file.name);
    const id = this.userId();
    if (!id) { // deferred mode
      this.state.set('done');
      this.doneText.set('Photo selected');
      this.fileChange.emit(file);
      return;
    }
    this.state.set('uploading');
    this.progress.set(0);
    this.sub = this.users.uploadAvatar(id, file).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) this.progress.set(Math.round((100 * ev.loaded) / ev.total));
        if (ev.type === HttpEventType.Response && ev.body) {
          this.currentUrl.set(ev.body.avatar_url);
          this.revoke();
          this.state.set('done');
          this.doneText.set('Photo updated');
          this.uploaded.emit(ev.body);
        }
      },
      error: (e: unknown) => this.reject(this.fromServer(e, file)),
    });
  }

  protected cancel(): void {
    this.sub?.unsubscribe();
    this.revoke();
    this.state.set(this.before === 'uploading' ? 'empty' : this.before);
  }

  protected remove(): void {
    const id = this.userId();
    if (!id) { // deferred: just forget the file
      this.revoke();
      this.state.set('empty');
      this.fileChange.emit(null);
      return;
    }
    this.removing.set(true);
    this.users.removeAvatar(id).subscribe({
      next: () => { this.removing.set(false); this.revoke(); this.currentUrl.set(''); this.state.set('empty'); this.removed.emit(); },
      error: () => this.removing.set(false),
    });
  }

  private reject(r: Rejection): void {
    this.revoke();
    this.rejection.set(r);
    this.state.set('rejected');
    if (!this.userId()) this.fileChange.emit(null);
  }

  private fromServer(e: unknown, file: File): Rejection {
    const hint = 'Use JPG, PNG or WebP up to 2 MB.';
    const status = e instanceof HttpErrorResponse ? e.status : 0;
    if (status === 413) return { title: `${file.name} is too large.`, hint };
    if (status === 415) return { title: `${file.name} isn't an image.`, hint };
    const err = apiError(e);
    return { title: `${file.name} was not uploaded.`, hint: err?.fields?.['file'] ?? err?.message ?? 'Check your connection and try again.' };
  }

  private revoke(): void {
    const p = this.preview();
    if (p) URL.revokeObjectURL(p);
    this.preview.set(null);
  }
}
