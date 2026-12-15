import { HttpClient, HttpEvent, HttpParams, HttpRequest } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { User, UserInput, UserListResponse, UserPage, UserPatch, UserQuery, Versioned } from './models';

const BASE = '/api/v1/users';

/** One method per HTTP method (brief §5c) plus the avatar calls. */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly http = inject(HttpClient);

  /** GET /users: query → params, X-Total-Count header → total. */
  list(q: UserQuery = {}): Observable<UserPage> {
    let params = new HttpParams();
    if (q.q?.trim()) params = params.set('q', q.q.trim());
    if (q.role?.length) params = params.set('role', q.role.join(','));
    if (q.status?.length) params = params.set('status', q.status.join(','));
    if (q.cursor) params = params.set('cursor', q.cursor);
    if (q.limit) params = params.set('limit', q.limit);
    return this.http.get<UserListResponse>(BASE, { params, observe: 'response' }).pipe(
      map((r) => ({
        items: r.body?.items ?? [],
        nextCursor: r.body?.next_cursor ?? null,
        total: Number(r.headers.get('X-Total-Count') ?? 0),
      })),
    );
  }

  get(id: string): Observable<Versioned> {
    return this.http.get<User>(`${BASE}/${id}`, { observe: 'response' }).pipe(map((r) => this.versioned(r.body!, r.headers.get('ETag'))));
  }

  create(body: UserInput): Observable<User> {
    return this.http.post<User>(BASE, body);
  }

  /** PUT: replaces every field. Sends If-Match so a stale edit gets 412. */
  replace(id: string, body: UserInput, etag: string): Observable<Versioned> {
    return this.http.put<User>(`${BASE}/${id}`, body, { headers: { 'If-Match': etag }, observe: 'response' })
      .pipe(map((r) => this.versioned(r.body!, r.headers.get('ETag'))));
  }

  /** PATCH: changes only the fields given. */
  patch(id: string, body: UserPatch, etag: string): Observable<Versioned> {
    return this.http.patch<User>(`${BASE}/${id}`, body, { headers: { 'If-Match': etag }, observe: 'response' })
      .pipe(map((r) => this.versioned(r.body!, r.headers.get('ETag'))));
  }

  remove(id: string): Observable<void> { return this.http.delete<void>(`${BASE}/${id}`); }
  restore(id: string): Observable<User> { return this.http.post<User>(`${BASE}/${id}/restore`, {}); }

  /** multipart/form-data, field "file", with progress events. Unsubscribe to cancel. */
  uploadAvatar(id: string, file: File): Observable<HttpEvent<User>> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.request<User>(new HttpRequest('PUT', `${BASE}/${id}/avatar`, form, { reportProgress: true }));
  }
  removeAvatar(id: string): Observable<void> { return this.http.delete<void>(`${BASE}/${id}/avatar`); }

  /** <img src> cannot send a Bearer header, so photos are fetched as blobs through HttpClient. */
  avatarBlob(url: string): Observable<Blob> { return this.http.get(url, { responseType: 'blob' }); }

  etagOf(u: User): string { return `"${u.version}"`; }
  private versioned(user: User, etag: string | null): Versioned { return { user, etag: etag ?? `"${user.version}"` }; }
}
