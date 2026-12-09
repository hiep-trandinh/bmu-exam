import { beforeEach, describe, expect, it, vi } from "vitest";
import { examPlans, exams } from "../../../db/schema";

const state = {
  planRow: null as Record<string, unknown> | null,
  examRow: { totalQuestions: 50 } as { totalQuestions: number } | null,
};

function makeDbMock() {
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => {
            if (table === examPlans) return state.planRow ? [state.planRow] : [];
            if (table === exams) return state.examRow ? [state.examRow] : [];
            return [];
          },
        }),
      }),
    }),
  };
}

vi.mock("../_shared/db", () => ({
  getDb: () => makeDbMock(),
}));

import authPlanInfoHandler, { resolvePublicPlanAvailability } from "../auth-plan-info";

describe("auth-plan-info QR landing endpoint", () => {
  beforeEach(() => {
    state.planRow = {
      planCode: "KSNK-261209-AB12",
      name: "Kỳ thi KSNK K23",
      roomName: "Phòng 01",
      durationMinutes: 45,
      status: "in_progress",
      scheduledStartAt: null,
      scheduledEndAt: null,
      examSnapshot: { totalQuestions: 40 },
      examId: "exam-1",
    };
    state.examRow = { totalQuestions: 40 };
  });

  it("evaluates public availability cleanly across statuses and shift schedule windows", () => {
    const startAt = new Date("2026-12-09T08:00:00.000Z");
    const endAt = new Date("2026-12-09T09:00:00.000Z");

    expect(
      resolvePublicPlanAvailability({
        status: "draft",
        scheduledStartAt: null,
        scheduledEndAt: null,
        hasSnapshot: false,
      }).canLoginNow
    ).toBe(false);

    expect(
      resolvePublicPlanAvailability(
        {
          status: "scheduled",
          scheduledStartAt: startAt,
          scheduledEndAt: endAt,
          hasSnapshot: true,
        },
        new Date("2026-12-09T07:50:00.000Z")
      ).canLoginNow
    ).toBe(false);

    expect(
      resolvePublicPlanAvailability(
        {
          status: "scheduled",
          scheduledStartAt: startAt,
          scheduledEndAt: endAt,
          hasSnapshot: true,
        },
        new Date("2026-12-09T08:15:00.000Z")
      ).canLoginNow
    ).toBe(true);

    expect(
      resolvePublicPlanAvailability(
        {
          status: "in_progress",
          scheduledStartAt: startAt,
          scheduledEndAt: endAt,
          hasSnapshot: true,
        },
        new Date("2026-12-09T09:05:00.000Z")
      ).canLoginNow
    ).toBe(false);
  });

  it("returns 400 when plan query param is missing and 404 when plan does not exist", async () => {
    const missingRes = await authPlanInfoHandler(
      new Request("https://example.com/api/auth/plan-info")
    );
    expect(missingRes.status).toBe(400);

    state.planRow = null;
    const notFoundRes = await authPlanInfoHandler(
      new Request("https://example.com/api/auth/plan-info?plan=UNKNOWN")
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("returns 200 with safe public metadata and zero secret fields", async () => {
    const res = await authPlanInfoHandler(
      new Request("https://example.com/api/auth/plan-info?plan=KSNK-261209-AB12")
    );
    const body = (await res.json()) as {
      ok: boolean;
      data: {
        plan: {
          planCode: string;
          name: string;
          roomName: string;
          totalQuestions: number;
          canLoginNow: boolean;
          examSnapshot?: unknown;
          planPasswordHash?: unknown;
        };
      };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.plan.planCode).toBe("KSNK-261209-AB12");
    expect(body.data.plan.totalQuestions).toBe(40);
    expect(body.data.plan.canLoginNow).toBe(true);
    expect(body.data.plan.examSnapshot).toBeUndefined();
    expect(body.data.plan.planPasswordHash).toBeUndefined();
  });
});
