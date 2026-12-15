import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { User, UserInput } from './models';
import { UserService } from './user.service';

const user: User = {
  object_id: 'u1', full_name: 'Rahul Nair', email: 'rahul@beinex.com', phone: '', department: 'Finance', role: 'manager',
  status: 'active', avatar_url: '', version: 2, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_active_at: null,
};
const input: UserInput = { full_name: 'Rahul Nair', email: 'rahul@beinex.com', phone: '', department: 'Finance', role: 'manager', status: 'active' };

describe('UserService', () => {
  let svc: UserService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(UserService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('list: sends query params and reads X-Total-Count', () => {
    let page: unknown;
    svc.list({ q: ' ra ', role: ['admin', 'manager'], status: ['active'], cursor: 'c1', limit: 6 }).subscribe((p) => (page = p));
    const req = http.expectOne((r) => r.url === '/api/v1/users');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('q')).toBe('ra');
    expect(req.request.params.get('role')).toBe('admin,manager');
    expect(req.request.params.get('status')).toBe('active');
    expect(req.request.params.get('cursor')).toBe('c1');
    expect(req.request.params.get('limit')).toBe('6');
    req.flush({ items: [user], next_cursor: 'c2' }, { headers: { 'X-Total-Count': '24' } });
    expect(page).toEqual({ items: [user], nextCursor: 'c2', total: 24 });
  });

  it('get: returns the ETag with the user', () => {
    let out: unknown;
    svc.get('u1').subscribe((v) => (out = v));
    http.expectOne('/api/v1/users/u1').flush(user, { headers: { ETag: '"2"' } });
    expect(out).toEqual({ user, etag: '"2"' });
  });

  it('create: POSTs the body', () => {
    svc.create(input).subscribe();
    const req = http.expectOne('/api/v1/users');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(input);
    req.flush(user);
  });

  it('replace: PUT with If-Match', () => {
    svc.replace('u1', input, '"2"').subscribe();
    const req = http.expectOne('/api/v1/users/u1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.headers.get('If-Match')).toBe('"2"');
    req.flush(user, { headers: { ETag: '"3"' } });
  });

  it('patch: PATCH with If-Match and only the changed field', () => {
    svc.patch('u1', { status: 'inactive' }, '"2"').subscribe();
    const req = http.expectOne('/api/v1/users/u1');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.headers.get('If-Match')).toBe('"2"');
    expect(req.request.body).toEqual({ status: 'inactive' });
    req.flush(user);
  });

  it('remove: DELETE', () => {
    svc.remove('u1').subscribe();
    const req = http.expectOne('/api/v1/users/u1');
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('uploadAvatar: multipart FormData, field "file", with progress events', () => {
    const file = new File([new Uint8Array(10)], 'me.png', { type: 'image/png' });
    svc.uploadAvatar('u1', file).subscribe();
    const req = http.expectOne('/api/v1/users/u1/avatar');
    expect(req.request.method).toBe('PUT');
    expect(req.request.reportProgress).toBe(true);
    expect((req.request.body as FormData).get('file')).toBeInstanceOf(File);
    req.flush(user);
  });
});
