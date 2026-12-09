import { apiErrorSchema } from '@collab/shared';

/** Anything with a `parse` method, such as a Zod schema. Keeps this module free of a zod import. */
export interface Parser<T> {
  parse(data: unknown): T;
}

export class ApiRequestError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number;
  readonly code: string;
  /** Field name -> message, from a VALIDATION_FAILED response. */
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown;
  parser?: Parser<T>;
  fetchImpl?: typeof fetch;
}

// These routes handle credentials themselves, so a 401 from them must never trigger a refresh.
const NO_REFRESH_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
];

// One refresh at a time: several requests failing together share a single rotation. Without this,
// the second refresh would present an already-rotated token and sign the user out.
let refreshInFlight: Promise<boolean> | undefined;

function refreshSession(fetchImpl: typeof fetch): Promise<boolean> {
  refreshInFlight ??= fetchImpl('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = undefined;
    });
  return refreshInFlight;
}

async function send(path: string, options: RequestOptions<unknown>, fetchImpl: typeof fetch) {
  const hasBody = options.body !== undefined;
  // FormData sets its own multipart Content-Type (with the boundary), so it must not be overridden.
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  try {
    return await fetchImpl(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: hasBody && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: !hasBody
        ? undefined
        : isForm
          ? (options.body as FormData)
          : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiRequestError(
      0,
      'NETWORK',
      'Cannot reach the server. Check your connection and try again.',
    );
  }
}

async function toError(response: Response): Promise<ApiRequestError> {
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = apiErrorSchema.safeParse(body);
  if (!parsed.success) {
    return new ApiRequestError(response.status, 'UNKNOWN', `Request failed (${response.status}).`);
  }

  const details = parsed.data.details;
  const fields =
    typeof details === 'object' && details !== null && 'fields' in details
      ? ((details as { fields: Record<string, string> }).fields ?? {})
      : {};
  return new ApiRequestError(response.status, parsed.data.code, parsed.data.message, fields);
}

export async function apiRequest<T = void>(
  path: string,
  options: RequestOptions<T> = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;

  let response = await send(path, options, fetchImpl);
  if (response.status === 401 && !NO_REFRESH_PATHS.includes(path)) {
    if (await refreshSession(fetchImpl)) {
      response = await send(path, options, fetchImpl);
    }
  }

  if (!response.ok) throw await toError(response);
  if (response.status === 204) return undefined as T;

  const json: unknown = await response.json();
  return options.parser ? options.parser.parse(json) : (json as T);
}
