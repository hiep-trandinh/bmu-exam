import type { ApiResponse } from "../shared/types";

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequestWithMeta<T>(
  path: string,
  init?: RequestInit
): Promise<{ data: T; serverTime: string }> {
  const res = await fetch(path, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const payload = (await res.json()) as ApiResponse<T>;
  if (!res.ok || !payload.ok) {
    const err = !payload.ok
      ? payload.error
      : { code: "HTTP_ERROR", message: "Yêu cầu thất bại." };
    throw new ApiClientError(res.status, err.code, err.message);
  }
  return { data: payload.data, serverTime: payload.serverTime };
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiRequestWithMeta<T>(path, init);
  return res.data;
}
