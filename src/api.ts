/**
 * API response error. `message` is the server's text (in English), meant for logs, not for display:
 * the interface picks its own message in the chosen language based on `status` (0 means no connection).
 */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const UNAUTHORIZED_EVENT = 'ns:unauthorized';

/** Server limits, learned when the app starts. */
export const limits = { maxUploadMb: 25 };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    // FormData (a file) goes without the header: the browser sets the type and part boundary itself.
    const isForm = body instanceof FormData;
    res = await fetch('/api' + path, {
      method,
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No connection to the server');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, data?.error ?? 'Server error');
  }
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: (path: string, body?: unknown) => request<unknown>('POST', path, body ?? {}),
  patch: (path: string, body: unknown) => request<unknown>('PATCH', path, body),
  delete: (path: string) => request<unknown>('DELETE', path),
  upload<T>(path: string, file: File) {
    const form = new FormData();
    form.append('file', file);
    return request<T>('POST', path, form);
  },
};
