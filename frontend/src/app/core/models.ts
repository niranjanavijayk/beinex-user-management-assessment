// TypeScript mirror of the Go API's JSON (Appendix A). Keep in sync with backend/internal/model.
export type Role = 'admin' | 'manager' | 'member';
export type Status = 'active' | 'inactive';

export interface User {
  object_id: string;
  full_name: string;
  email: string;
  phone: string;
  department: string;
  role: Role;
  status: Status;
  avatar_url: string; // '' = no photo → show initials
  version: number;
  created_at: string;
  updated_at: string;
  last_active_at: string | null;
}

/** Body of POST /users and PUT /users/:id. */
export interface UserInput {
  full_name: string;
  email: string;
  phone: string;
  department: string;
  role: Role;
  status: Status;
  password?: string;
}
/** Body of PATCH /users/:id: only what changes. */
export type UserPatch = Partial<Omit<UserInput, 'password'>>;

export interface LoginRequest { email: string; password: string; }
export interface RegisterRequest {
  full_name: string; email: string; password: string; phone: string; department: string;
}
export interface AuthResponse { user: User; token: string; }

export interface UserListResponse { items: User[]; next_cursor: string | null; }
export interface UserQuery {
  q?: string; role?: Role[]; status?: Status[]; cursor?: string; limit?: number;
}
/** What UserService.list() hands to the UI: body plus the X-Total-Count header. */
export interface UserPage { items: User[]; nextCursor: string | null; total: number; }

export interface ApiErrorEnvelope {
  error: { code: string; message: string; fields?: Record<string, string> };
}
/** A user together with the ETag header it came with (needed for If-Match). */
export interface Versioned { user: User; etag: string; }

export const DEPARTMENTS = [
  'Internal Audit', 'Finance', 'IT', 'Compliance', 'Human Resources', 'Operations', 'Treasury',
] as const;
export const ROLES: Role[] = ['admin', 'manager', 'member'];
export const STATUSES: Status[] = ['active', 'inactive'];
