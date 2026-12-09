// 服务端信封契约：成功 { ok: true, data }，失败 { ok: false, code, message }。
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface Page<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload: { ok: boolean; code?: string; message?: string; data?: T };
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    throw new ApiError(response.status, 'BAD_RESPONSE', `响应不是 JSON：${response.status}`);
  }
  if (!response.ok || payload.ok !== true) {
    throw new ApiError(response.status, payload.code ?? 'REQUEST_FAILED', payload.message ?? `请求失败：${response.status}`);
  }
  return payload.data as T;
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>('GET', path),
  post: <T>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body ?? {}),
};
