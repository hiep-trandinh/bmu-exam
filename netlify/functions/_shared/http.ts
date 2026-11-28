import type { ApiError, ApiSuccess } from "../../../src/shared/types";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function jsonOk<T>(data: T, status = 200, headers?: HeadersInit): Response {
  const payload: ApiSuccess<T> = {
    ok: true,
    data,
    serverTime: new Date().toISOString(),
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}

export function jsonError(error: unknown): Response {
  if (error instanceof HttpError) {
    const payload: ApiError = {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    };
    return new Response(JSON.stringify(payload), {
      status: error.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  console.error("Unhandled API error:", error);
  const payload: ApiError = {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
    },
  };
  return new Response(JSON.stringify(payload), {
    status: 500,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function parseJsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "VALIDATION_ERROR", "Dữ liệu JSON gửi lên không hợp lệ.");
  }
}

export function getSubPath(req: Request, prefix: string): string {
  const pathname = new URL(req.url).pathname;
  if (pathname.startsWith(prefix)) {
    return pathname.slice(prefix.length) || "/";
  }
  const fnMarker = "/.netlify/functions/";
  const idx = pathname.indexOf(fnMarker);
  if (idx >= 0) {
    const rest = pathname.slice(idx + fnMarker.length);
    const slashIdx = rest.indexOf("/");
    return slashIdx >= 0 ? rest.slice(slashIdx) : "/";
  }
  return "/";
}
