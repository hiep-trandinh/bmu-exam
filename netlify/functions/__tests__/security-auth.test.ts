import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it } from "vitest";
import type { ExamSnapshot } from "../../../db/schema";
import { buildStudentQuestionsPayload } from "../../../src/shared/exam-engine";
import {
  buildAuthCookie,
  parseCookies,
  signAdminToken,
  signStudentToken,
  verifyAdminToken,
  verifyStudentToken,
} from "../_shared/auth";
import { verifyStudentLoginPassword } from "../auth-student-login";

describe("security-auth & zero-answer-leakage", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-at-least-32-characters-long";
    process.env.APP_ENV = "production";
  });

  it("signs and verifies admin/student JWTs and rejects tampered tokens", async () => {
    const adminJwt = await signAdminToken({
      sub: "admin-1",
      role: "admin",
      fullName: "Quản trị viên",
      username: "admin01",
    });
    const decodedAdmin = await verifyAdminToken(adminJwt);
    expect(decodedAdmin.sub).toBe("admin-1");
    expect(decodedAdmin.role).toBe("admin");

    const studentJwt = await signStudentToken({
      sub: "stu-1",
      role: "student",
      mssv: "0012345",
      fullName: "Nguyễn Văn A",
      className: "Y23",
      planId: "plan-1",
      sid: "sid-123",
    });
    const decodedStu = await verifyStudentToken(studentJwt);
    expect(decodedStu.mssv).toBe("0012345");
    expect(decodedStu.sid).toBe("sid-123");

    // Chặn tuyệt đối student token giả mạo làm admin token
    await expect(verifyAdminToken(studentJwt)).rejects.toThrow(/không hợp lệ/i);
    // Chặn tuyệt đối admin token dùng ở student guard
    await expect(verifyStudentToken(adminJwt)).rejects.toThrow(/không hợp lệ/i);
    // Chặn token bị sửa chữ ký
    await expect(verifyAdminToken(`${adminJwt}tampered`)).rejects.toThrow();
  });

  it("builds HttpOnly Secure SameSite=Lax cookies and parses encoded cookies", () => {
    const cookie = buildAuthCookie("ksnk_student_token", "abc=123;xyz", 3600);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Path=/");

    const req = new Request("https://example.com", {
      headers: { cookie: `other=1; ksnk_student_token=${encodeURIComponent("abc=123;xyz")}` },
    });
    const parsed = parseCookies(req);
    expect(parsed.ksnk_student_token).toBe("abc=123;xyz");
  });

  it("strips all isCorrect flags from student exam delivery payload", () => {
    const snapshot: ExamSnapshot = {
      examId: "ex-1",
      title: "KSNK Cơ bản",
      version: 1,
      totalQuestions: 1,
      maxScore: 10,
      questions: [
        {
          id: "q-1",
          orderIndex: 1,
          content: "Khi nào cần rửa tay?",
          options: [
            { id: "o-1", optionKey: "A", content: "Trước khi tiếp xúc NB", isCorrect: true },
            { id: "o-2", optionKey: "B", content: "Không cần", isCorrect: false },
            { id: "o-3", optionKey: "C", content: "Tùy ý", isCorrect: false },
            { id: "o-4", optionKey: "D", content: "Chỉ cuối ngày", isCorrect: false },
          ],
        },
      ],
    };

    const payload = buildStudentQuestionsPayload(snapshot, ["q-1"], {
      "q-1": ["o-2", "o-1", "o-4", "o-3"],
    });
    expect(payload).toHaveLength(1);
    const json = JSON.stringify(payload);
    expect(json).not.toContain("isCorrect");
    expect(json).not.toContain("explanation");
    expect(payload[0].options.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
  });

  it("verifies student login password across account, plan, and override hashes", async () => {
    const planHash = await bcrypt.hash("PLAN123", 4);
    const accountHash = await bcrypt.hash("SV2026", 4);
    const overrideHash = await bcrypt.hash("CAP999", 4);

    // Account password works when no override is set
    await expect(
      verifyStudentLoginPassword("SV2026", {
        overridePasswordHash: null,
        accountPasswordHash: accountHash,
        planPasswordHash: planHash,
      })
    ).resolves.toBe(true);

    // Plan password still works as well
    await expect(
      verifyStudentLoginPassword("PLAN123", {
        overridePasswordHash: null,
        accountPasswordHash: accountHash,
        planPasswordHash: planHash,
      })
    ).resolves.toBe(true);

    // Wrong password rejected
    await expect(
      verifyStudentLoginPassword("WRONG", {
        overridePasswordHash: null,
        accountPasswordHash: accountHash,
        planPasswordHash: planHash,
      })
    ).resolves.toBe(false);

    // Explicit override password restricts login exclusively to override
    await expect(
      verifyStudentLoginPassword("CAP999", {
        overridePasswordHash: overrideHash,
        accountPasswordHash: accountHash,
        planPasswordHash: planHash,
      })
    ).resolves.toBe(true);

    await expect(
      verifyStudentLoginPassword("SV2026", {
        overridePasswordHash: overrideHash,
        accountPasswordHash: accountHash,
        planPasswordHash: planHash,
      })
    ).resolves.toBe(false);
  });
});
