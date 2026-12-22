import { notifyUnauthenticated } from './authEvents.js';

export interface ApiErrorShape {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export class ApiClientError extends Error implements ApiErrorShape {
  constructor(
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    public status?: number,
  ) {
    super(message);
  }
}

interface ErrorEnvelopeLike {
  error?: { code?: string; message?: string; fields?: Record<string, string> };
}

/** Also reports an ended session, so every request helper does so just by building its error. */
export function apiErrorFromBody(body: unknown, status: number, fallback: string): ApiClientError {
  const err = (body as ErrorEnvelopeLike | null)?.error;
  if (status === 401 && err?.code === 'UNAUTHENTICATED') notifyUnauthenticated();
  return new ApiClientError(
    err?.code ?? 'INTERNAL',
    err?.message ?? (fallback || 'Request failed'),
    err?.fields,
    status,
  );
}
