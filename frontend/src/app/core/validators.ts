import { AbstractControl, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import { apiError } from './api-error';

// Same rules as the server (Appendix A2 / backend/internal/model/user.go).
const fn =
  (check: (v: string) => string, trim = true): ValidatorFn =>
  (c) => {
    const raw = String(c.value ?? '');
    const m = check(trim ? raw.trim() : raw);
    return m ? { message: m } : null;
  };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const fullNameV = fn((v) =>
  !v ? 'Full name is required.' : v.length < 2 || v.length > 120 ? 'Full name must be 2 to 120 characters.' : '');
export const personNameV = (label: string) => fn((v) => (!v ? `${label} is required.` : v.length > 60 ? `${label} is too long.` : ''));
export const emailV = fn((v) =>
  !v ? 'Email is required.' : !EMAIL_RE.test(v) || v.length > 254 ? 'Enter a valid email address.' : '');
export const phoneV = fn((v) =>
  v && (!/^[0-9 +()\-]*$/.test(v) || v.length > 30) ? 'Phone may only contain digits, spaces and + ( ) -' : '');
export const departmentV = fn((v) => (v.length > 80 ? 'Department must be 80 characters or fewer.' : ''));
export const passwordV = fn((v) => passwordProblem(v), false);
export const requiredTrue: ValidatorFn = (c) => (c.value === true ? null : { message: 'You must accept the Terms and Privacy Policy.' });

export function passwordProblem(v: string): string {
  if (!v) return 'Password is required.';
  if (v.length < 8 || v.length > 72) return 'Password must be 8 to 72 characters.';
  if (!/[A-Z]/.test(v) || !/[a-z]/.test(v) || !/\d/.test(v))
    return 'Password needs an upper-case letter, a lower-case letter and a number.';
  return '';
}

/** What is missing from a password, for the strength meter hint. */
export function passwordStrength(v: string): { score: number; label: 'Empty' | 'Weak' | 'Fair' | 'Strong'; hint: string } {
  if (!v) return { score: 0, label: 'Empty', hint: '8+ characters with upper, lower and a number' };
  const missing: string[] = [];
  if (v.length < 8) missing.push('8+ characters');
  if (!/[A-Z]/.test(v)) missing.push('an upper-case letter');
  if (!/[a-z]/.test(v)) missing.push('a lower-case letter');
  if (!/\d/.test(v)) missing.push('a number');
  const score = 4 - missing.length;
  if (missing.length === 0) return { score: v.length >= 12 ? 4 : 3, label: 'Strong', hint: '8+ characters with upper, lower and a number' };
  return { score: Math.max(1, score - 1), label: score >= 3 ? 'Fair' : 'Weak', hint: 'add ' + missing.join(', ') };
}

export const matchesV = (other: string): ValidatorFn => (c: AbstractControl): ValidationErrors | null => {
  const o = c.parent?.get(other);
  return o && c.value !== o.value ? { message: 'Passwords do not match.' } : null;
};

/** Text to show under a control: a server (422) message or the first client-side one. */
export function errorText(c: AbstractControl | null): string | null {
  const e = c?.errors;
  return e ? ((e['server'] ?? e['message']) as string | undefined) ?? null : null;
}

/**
 * Puts the API's per-field 422 messages onto the matching controls. `map` renames API fields to
 * control names. Returns true if at least one message was placed. Typing in the field clears it.
 */
export function applyServerErrors(form: FormGroup, err: unknown, map: Record<string, string> = {}): boolean {
  const fields = apiError(err)?.fields;
  if (!fields) return false;
  let placed = false;
  for (const [field, message] of Object.entries(fields)) {
    const ctrl = form.get(map[field] ?? field);
    if (ctrl) {
      ctrl.setErrors({ server: message });
      ctrl.markAsTouched();
      placed = true;
    }
  }
  return placed;
}
