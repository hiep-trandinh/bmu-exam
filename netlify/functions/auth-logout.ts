import type { Config } from "@netlify/functions";
import {
  ADMIN_COOKIE_NAME,
  STUDENT_COOKIE_NAME,
  buildAuthCookie,
} from "./_shared/auth";
import { HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/logout",
};

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const body = await parseJsonBody<{ scope?: "admin" | "student" }>(req).catch(() => ({
      scope: "admin" as const,
    }));
    const cookieName = body.scope === "student" ? STUDENT_COOKIE_NAME : ADMIN_COOKIE_NAME;
    const clearCookie = buildAuthCookie(cookieName, "", 0);
    return jsonOk({ loggedOut: true }, 200, { "Set-Cookie": clearCookie });
  } catch (err) {
    return jsonError(err);
  }
};
