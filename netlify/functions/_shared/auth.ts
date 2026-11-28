import { SignJWT, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import { users } from "../../../db/schema";
import { getDb } from "./db";
import { HttpError } from "./http";

export const ADMIN_COOKIE_NAME = "ksnk_admin_token";
export const STUDENT_COOKIE_NAME = "ksnk_student_token";

export interface AdminTokenPayload {
  sub: string;
  role: "admin" | "proctor";
  fullName: string;
  username: string | null;
}

export interface StudentTokenPayload {
  sub: string;
  role: "student";
  mssv: string;
  fullName: string;
  className: string | null;
  planId: string;
  sid: string;
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Thiếu hoặc JWT_SECRET quá ngắn (yêu cầu >= 16 ký tự).");
  }
  return new TextEncoder().encode(secret);
}

export async function signAdminToken(payload: AdminTokenPayload): Promise<string> {
  return new SignJWT({
    role: payload.role,
    fullName: payload.fullName,
    username: payload.username,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(getJwtSecret());
}

export async function verifyAdminToken(token: string): Promise<AdminTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.sub || (payload.role !== "admin" && payload.role !== "proctor")) {
      throw new HttpError(401, "UNAUTHORIZED", "Phiên đăng nhập không hợp lệ.");
    }
    return {
      sub: payload.sub,
      role: payload.role,
      fullName: String(payload.fullName ?? ""),
      username: payload.username ? String(payload.username) : null,
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn hoặc không hợp lệ.");
  }
}

export async function signStudentToken(payload: StudentTokenPayload): Promise<string> {
  return new SignJWT({
    role: "student",
    mssv: payload.mssv,
    fullName: payload.fullName,
    className: payload.className,
    planId: payload.planId,
    sid: payload.sid,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("6h")
    .sign(getJwtSecret());
}

export async function verifyStudentToken(token: string): Promise<StudentTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.sub || payload.role !== "student" || !payload.planId || !payload.sid) {
      throw new HttpError(401, "UNAUTHORIZED", "Phiên dự thi không hợp lệ.");
    }
    return {
      sub: payload.sub,
      role: "student",
      mssv: String(payload.mssv ?? ""),
      fullName: String(payload.fullName ?? ""),
      className: payload.className ? String(payload.className) : null,
      planId: String(payload.planId),
      sid: String(payload.sid),
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(401, "UNAUTHORIZED", "Phiên dự thi đã hết hạn. Vui lòng đăng nhập lại.");
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const cookieHeader = req.headers.get("cookie") ?? "";
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex > 0) {
      const key = part.slice(0, eqIndex).trim();
      const value = part.slice(eqIndex + 1).trim();
      result[key] = decodeURIComponent(value);
    }
  }
  return result;
}

export function buildAuthCookie(name: string, value: string, maxAgeSeconds: number): string {
  const isProd = process.env.APP_ENV === "production" || process.env.CONTEXT === "production";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isProd) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export async function requireAdmin(
  req: Request,
  allowedRoles: Array<"admin" | "proctor"> = ["admin", "proctor"]
): Promise<AdminTokenPayload> {
  const cookies = parseCookies(req);
  const token = cookies[ADMIN_COOKIE_NAME];
  if (!token) {
    throw new HttpError(401, "UNAUTHORIZED", "Vui lòng đăng nhập tài khoản quản trị.");
  }
  const decoded = await verifyAdminToken(token);
  if (!allowedRoles.includes(decoded.role)) {
    throw new HttpError(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
  }

  const db = getDb();
  const [userRow] = await db
    .select({ id: users.id, isActive: users.isActive, role: users.role })
    .from(users)
    .where(and(eq(users.id, decoded.sub), isNull(users.deletedAt)))
    .limit(1);

  if (!userRow || !userRow.isActive || (userRow.role !== "admin" && userRow.role !== "proctor")) {
    throw new HttpError(401, "UNAUTHORIZED", "Tài khoản quản trị đã bị khóa hoặc không tồn tại.");
  }

  return decoded;
}

export async function requireStudent(req: Request): Promise<StudentTokenPayload> {
  const cookies = parseCookies(req);
  const token = cookies[STUDENT_COOKIE_NAME];
  if (!token) {
    throw new HttpError(401, "UNAUTHORIZED", "Vui lòng đăng nhập bằng MSSV để dự thi.");
  }
  const decoded = await verifyStudentToken(token);

  const db = getDb();
  const [userRow] = await db
    .select({ id: users.id, isActive: users.isActive, role: users.role })
    .from(users)
    .where(and(eq(users.id, decoded.sub), isNull(users.deletedAt)))
    .limit(1);

  if (!userRow || !userRow.isActive || userRow.role !== "student") {
    throw new HttpError(401, "UNAUTHORIZED", "Tài khoản thí sinh đã bị khóa hoặc không tồn tại.");
  }

  return decoded;
}
