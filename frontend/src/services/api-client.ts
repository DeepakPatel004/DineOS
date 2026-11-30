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

const DEFAULT_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';

class ApiClient {
  private baseUrl: string;
  private authToken: string | null = null;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  setAuthToken(token: string | null): void {
    this.authToken = token;
  }

  isConfigured(): boolean {
    return this.baseUrl.length > 0;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new ApiError({
        message:
          'Backend API URL is not configured yet. Set VITE_API_BASE_URL or switch to Demo Adapter mode to preview the floor workspace.',
        status: 0,
        code: 'BACKEND_NOT_CONFIGURED',
        isUnconfigured: true,
      });
    }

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

    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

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
            ? `Unable to reach DineOS backend (${error.message}). Verify the Express server is running at ${this.baseUrl}.`
            : `Unable to reach DineOS backend at ${this.baseUrl}.`,
        status: 0,
        code: 'NETWORK_UNREACHABLE',
        isNetworkError: true,
      });
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson ? await response.json().catch(() => null) : await response.text().catch(() => null);

    if (!response.ok) {
      const serverMessage =
        (payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
          ? payload.message
          : null) ??
        (response.status === 409
          ? 'This table was just acquired by another terminal.'
          : response.status === 404
            ? 'Requested resource or endpoint was not found on the backend.'
            : `Backend request failed with status ${response.status}.`);

      const serverCode =
        payload && typeof payload === 'object' && 'code' in payload && typeof payload.code === 'string'
          ? payload.code
          : `HTTP_${response.status}`;

      throw new ApiError({
        message: serverMessage,
        status: response.status,
        code: serverCode,
        details: payload,
      });
    }

    return payload as T;
  }

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {...options, method: 'GET'});
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {...options, method: 'POST', body});
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {...options, method: 'PATCH', body});
  }
}

export const apiClient = new ApiClient(DEFAULT_BASE_URL);
