export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isNetworkError: boolean;
  readonly isUnconfigured: boolean;

  constructor(options: {
    message: string;
    status?: number;
    code?: string;
    details?: unknown;
    isNetworkError?: boolean;
    isUnconfigured?: boolean;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'API_ERROR';
    this.details = options.details;
    this.isNetworkError = options.isNetworkError ?? false;
    this.isUnconfigured = options.isUnconfigured ?? false;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  idempotencyKey?: string;
  outletId?: string;
  signal?: AbortSignal;
}

const TOKEN_STORAGE_KEY = 'dineos.auth.token';
const DEFAULT_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';

function loadStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

class ApiClient {
  private baseUrl: string;
  private authToken: string | null = typeof window !== 'undefined' ? loadStoredToken() : null;
  private onUnauthorized: (() => void) | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  getAuthToken(): string | null {
    return this.authToken;
  }

  setAuthToken(token: string | null): void {
    this.authToken = token;
    if (typeof window !== 'undefined') {
      saveStoredToken(token);
    }
  }

  setOnUnauthorized(handler: (() => void) | null): void {
    this.onUnauthorized = handler;
  }

  isConfigured(): boolean {
    return true;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const headers = new Headers(options.headers);
    headers.set('Accept', 'application/json');

    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.authToken) {
      headers.set('Authorization', `Bearer ${this.authToken}`);
    }
    if (options.idempotencyKey) {
      headers.set('Idempotency-Key', options.idempotencyKey);
    }
    if (options.outletId) {
      headers.set('X-Outlet-Id', options.outletId);
    }

    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${this.baseUrl}${normalizedPath}`;

    let response: Response;
    try {
      response = await fetch(url, {
        ...options,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch (error) {
      throw new ApiError({
        message:
          error instanceof Error
            ? `Unable to reach DineOS backend (${error.message}). Verify the Express server is running.`
            : 'Unable to reach DineOS backend.',
        status: 0,
        code: 'NETWORK_UNREACHABLE',
        isNetworkError: true,
      });
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson
      ? await response.json().catch(() => null)
      : await response.text().catch(() => null);

    if (!response.ok) {
      const errorObj =
        payload && typeof payload === 'object' && 'error' in payload && payload.error && typeof payload.error === 'object'
          ? (payload.error as { code?: unknown; message?: unknown; details?: unknown })
          : null;

      const serverMessage =
        (errorObj && typeof errorObj.message === 'string' ? errorObj.message : null) ??
        (payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
          ? payload.message
          : null) ??
        `Request failed with status ${response.status}.`;

      const serverCode =
        (errorObj && typeof errorObj.code === 'string' ? errorObj.code : null) ??
        (payload && typeof payload === 'object' && 'code' in payload && typeof payload.code === 'string'
          ? payload.code
          : `HTTP_${response.status}`);

      if (response.status === 401 && !normalizedPath.startsWith('/api/auth/login') && !normalizedPath.startsWith('/api/auth/verify-pin')) {
        this.setAuthToken(null);
        this.onUnauthorized?.();
      }

      throw new ApiError({
        message: serverMessage,
        status: response.status,
        code: serverCode,
        details: errorObj?.details ?? payload,
      });
    }

    if (
      payload &&
      typeof payload === 'object' &&
      'success' in payload &&
      (payload as { success?: unknown }).success === true &&
      'data' in payload
    ) {
      return (payload as { data: T }).data;
    }

    return payload as T;
  }

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient(DEFAULT_BASE_URL);
