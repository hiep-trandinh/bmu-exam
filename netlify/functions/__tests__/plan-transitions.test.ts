import { describe, expect, it } from "vitest";
import { ALLOWED_PLAN_TRANSITIONS } from "../../../src/shared/types";
import { createPlanSchema } from "../admin-plans";

describe("exam plan state machine", () => {
  it("enforces valid transitions from draft -> ready -> in_progress -> paused -> completed -> archived", () => {
    expect(ALLOWED_PLAN_TRANSITIONS.draft).toEqual(["ready"]);
    expect(ALLOWED_PLAN_TRANSITIONS.ready).toContain("in_progress");
    expect(ALLOWED_PLAN_TRANSITIONS.ready).toContain("scheduled");
    expect(ALLOWED_PLAN_TRANSITIONS.in_progress).toEqual(["paused", "completed"]);
    expect(ALLOWED_PLAN_TRANSITIONS.paused).toEqual(["in_progress", "completed"]);
    expect(ALLOWED_PLAN_TRANSITIONS.completed).toEqual(["archived"]);
    expect(ALLOWED_PLAN_TRANSITIONS.archived).toEqual([]);
  });

  it("validates createPlanSchema with optional scheduledStartAt and scheduledEndAt", () => {
    const parsed = createPlanSchema.safeParse({
      name: "Ca thi sáng 09/12",
      examId: "11111111-1111-4111-8111-111111111111",
      roomName: "Phòng 01",
      durationMinutes: 45,
      scheduledStartAt: "2026-12-09T01:00:00.000Z",
      scheduledEndAt: "2026-12-09T02:30:00.000Z",
      planPassword: "KSNK26",
    });
    expect(parsed.success).toBe(true);
  });
});
