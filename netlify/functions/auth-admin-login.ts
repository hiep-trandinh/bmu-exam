import type { Config } from "@netlify/functions";
import bcrypt from "bcryptjs";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { users } from "../../db/schema";
import {
  ADMIN_COOKIE_NAME,
  buildAuthCookie,
  signAdminToken,
} from "./_shared/auth";
import { getDb } from "./_shared/db";
import { HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/admin-login",
};

const loginSchema = z.object({
  username: z.string().trim().min(1, "Vui lòng nhập tên đăng nhập."),
  password: z.string().min(1, "Vui lòng nhập mật khẩu."),
});

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const body = await parseJsonBody<unknown>(req);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
    }

    const db = getDb();
    const [user] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.username, parsed.data.username),
          inArray(users.role, ["admin", "proctor"]),
          isNull(users.deletedAt)
        )
      )
      .limit(1);

    if (!user || !user.passwordHash) {
      throw new HttpError(401, "UNAUTHORIZED", "Tên đăng nhập hoặc mật khẩu không đúng.");
    }
    if (!user.isActive) {
      throw new HttpError(403, "FORBIDDEN", "Tài khoản quản trị đang bị khóa.");
    }

    const validPassword = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!validPassword) {
      throw new HttpError(401, "UNAUTHORIZED", "Tên đăng nhập hoặc mật khẩu không đúng.");
    }

    const role = user.role === "proctor" ? "proctor" : "admin";
    const token = await signAdminToken({
      sub: user.id,
      role,
      fullName: user.fullName,
      username: user.username,
    });

    const cookie = buildAuthCookie(ADMIN_COOKIE_NAME, token, 60 * 60 * 12);
    return jsonOk(
      {
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          role,
        },
      },
      200,
      { "Set-Cookie": cookie }
    );
  } catch (err) {
    return jsonError(err);
  }
};
