import { describe, expect, it } from "vitest";
import { ALLOWED_PLAN_TRANSITIONS } from "../../../src/shared/types";

describe("exam plan state machine", () => {
  it("enforces valid transitions from draft -> ready -> in_progress -> paused -> completed -> archived", () => {
    expect(ALLOWED_PLAN_TRANSITIONS.draft).toEqual(["ready"]);
    expect(ALLOWED_PLAN_TRANSITIONS.ready).toContain("in_progress");
    expect(ALLOWED_PLAN_TRANSITIONS.in_progress).toEqual(["paused", "completed"]);
    expect(ALLOWED_PLAN_TRANSITIONS.paused).toEqual(["in_progress", "completed"]);
    expect(ALLOWED_PLAN_TRANSITIONS.completed).toEqual(["archived"]);
    expect(ALLOWED_PLAN_TRANSITIONS.archived).toEqual([]);
  });
});
