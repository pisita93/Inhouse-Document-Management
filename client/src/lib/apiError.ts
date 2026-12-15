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

export function apiErrorFromBody(body: unknown, status: number, fallback: string): ApiClientError {
  const err = (body as ErrorEnvelopeLike | null)?.error;
  return new ApiClientError(
    err?.code ?? 'INTERNAL',
    err?.message ?? (fallback || 'Request failed'),
    err?.fields,
    status,
  );
}
