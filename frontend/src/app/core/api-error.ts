import { HttpErrorResponse } from '@angular/common/http';
import { ApiErrorEnvelope } from './models';

export function apiError(e: unknown): ApiErrorEnvelope['error'] | null {
  if (e instanceof HttpErrorResponse && e.error && typeof e.error === 'object' && 'error' in e.error) {
    return (e.error as ApiErrorEnvelope).error;
  }
  return null;
}
export const statusOf = (e: unknown): number => (e instanceof HttpErrorResponse ? e.status : -1);
export const messageOf = (e: unknown, fallback = 'Something went wrong. Please try again.'): string =>
  apiError(e)?.message ?? fallback;
