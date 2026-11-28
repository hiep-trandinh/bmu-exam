import type { Config } from "@netlify/functions";
import { requireAdmin } from "./_shared/auth";
import { HttpError, jsonError, jsonOk } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/me",
};

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const admin = await requireAdmin(req, ["admin", "proctor"]);
    return jsonOk({
      user: {
        id: admin.sub,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
};
