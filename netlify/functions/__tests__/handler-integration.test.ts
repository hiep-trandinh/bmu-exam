import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  plan: null as Record<string, unknown> | null,
  attempt: null as Record<string, unknown> | null,
};

function makeQueryMock() {
  let callIndex = 0;
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            callIndex++;
            if (callIndex === 1) return state.plan ? [state.plan] : [];
            if (callIndex === 2) return state.attempt ? [state.attempt] : [];
            return [];
          },
        }),
      }),
    }),
  };
}

vi.mock("../_shared/db", () => ({
  getDb: () => makeQueryMock(),
}));

vi.mock("../_shared/auth", () => ({
  requireStudent: async () => ({
    sub: "11111111-1111-4111-8111-111111111111",
    role: "student",
    mssv: "0012345",
    fullName: "Nguyễn Văn A",
    className: "Y23",
    planId: "22222222-2222-4222-8222-222222222222",
    sid: "33333333-3333-4333-8333-333333333333",
  }),
  requireAdmin: async () => ({
    sub: "99999999-9999-4999-8999-999999999999",
    role: "admin",
    fullName: "Admin",
    username: "admin",
  }),
}));

import studentExamHandler from "../student-exam";
import testCleanupHandler from "../admin-test-cleanup";

describe("handler-integration (security, pause, session lock, cleanup guard)", () => {
  beforeEach(() => {
    state.plan = {
      id: "22222222-2222-4222-8222-222222222222",
      planCode: "KSNK-01",
      status: "in_progress",
      durationMinutes: 45,
      isTest: false,
      examSnapshot: {
        examId: "ex-1",
        title: "KSNK",
        version: 1,
        totalQuestions: 1,
        maxScore: 10,
        questions: [],
      },
    };
    state.attempt = {
      id: "44444444-4444-4444-8444-444444444444",
      examPlanId: "22222222-2222-4222-8222-222222222222",
      studentId: "11111111-1111-4111-8111-111111111111",
      activeSessionToken: "33333333-3333-4333-8333-333333333333",
      questionOrder: [],
      optionOrders: {},
      startedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 44 * 60_000),
      status: "in_progress",
      violationCount: 0,
      maxClientSeq: 0,
    };
  });

  it("blocks duplicate session with 409 SESSION_REPLACED when activeSessionToken differs", async () => {
    state.attempt!.activeSessionToken = "55555555-5555-4555-8555-555555555555";
    const req = new Request("https://example.com/api/student/attempt/start", { method: "POST" });
    const res = await studentExamHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("SESSION_REPLACED");
  });

  it("blocks saving answers with 422 PLAN_PAUSED when exam plan is paused", async () => {
    state.plan!.status = "paused";
    const req = new Request("https://example.com/api/student/attempt/answers", {
      method: "POST",
      body: JSON.stringify({
        questionId: "66666666-6666-4666-8666-666666666666",
        selectedOptionId: "77777777-7777-4777-8777-777777777777",
        clientSeq: 1,
        clientUpdatedAt: new Date().toISOString(),
      }),
    });
    const res = await studentExamHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(422);
    expect(body.error.code).toBe("PLAN_PAUSED");
  });

  it("forbids viewing detailed answers with 403 while attempt is still in_progress", async () => {
    const req = new Request("https://example.com/api/student/attempt/result", { method: "GET" });
    const res = await studentExamHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("forbids deleting official exam plans (isTest=false) on test-cleanup endpoint", async () => {
    const req = new Request("https://example.com/api/admin/test-cleanup/delete", {
      method: "POST",
      body: JSON.stringify({
        planId: "22222222-2222-4222-8222-222222222222",
        confirmPlanCode: "KSNK-01",
        reason: "Thử xóa nhầm kỳ thi chính thức",
      }),
    });
    const res = await testCleanupHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
  });
});
