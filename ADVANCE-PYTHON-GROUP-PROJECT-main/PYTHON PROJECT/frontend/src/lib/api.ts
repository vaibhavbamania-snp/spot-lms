export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessTokenRef: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessTokenRef = token;
}

export function getAccessToken(): string | null {
  return accessTokenRef;
}

export function resolveFileUrl(fileId: string, download = false): string {
  return `${API_BASE_URL}/files/${fileId}${download ? '?download=1' : ''}`;
}

async function tryRefreshToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { accessToken?: string };
        accessTokenRef = data.accessToken ?? null;
        return accessTokenRef;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const { skipAuthRefresh, headers, body, ...rest } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const mergedHeaders = new Headers(headers);
  if (!isFormData && !mergedHeaders.has('Content-Type') && body !== undefined) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (accessTokenRef && !mergedHeaders.has('Authorization')) {
    mergedHeaders.set('Authorization', `Bearer ${accessTokenRef}`);
  }

  let res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    body,
    headers: mergedHeaders,
    credentials: 'include',
  });

  if (res.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/login') && path !== '/auth/refresh') {
    const newToken = await tryRefreshToken();
    if (newToken) {
      mergedHeaders.set('Authorization', `Bearer ${newToken}`);
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...rest,
        body,
        headers: mergedHeaders,
        credentials: 'include',
      });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errPayload = typeof data === 'object' && data !== null && 'error' in data
      ? (data as { error: { message?: string; code?: string; details?: unknown } }).error
      : undefined;
    throw new ApiError(
      errPayload?.message || `Request failed with status ${res.status}`,
      res.status,
      errPayload?.code,
      errPayload?.details
    );
  }

  return data as T;
}
