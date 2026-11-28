import { describe, expect, it } from "vitest";
import { getAuditActionLabel } from "../audit-labels";
import { buildExamTimelineBuckets, computeSubmissionRate } from "../monitor-stats";
import type { MonitorStudentRowDto } from "../types";

function makeStudent(overrides: Partial<MonitorStudentRowDto>): MonitorStudentRowDto {
  return {
    studentId: "s-1",
    mssv: "001",
    fullName: "Sinh viên",
    className: null,
    addedDuringExam: false,
    hasOverridePassword: false,
    attemptId: "a-1",
    attemptStatus: "in_progress",
    startedAt: "2026-11-28T08:01:00.000Z",
    expiresAt: "2026-11-28T08:46:00.000Z",
    extraMinutes: 0,
    submittedAt: null,
    answeredCount: 10,
    score: null,
    correctCount: null,
    violationCount: 0,
    lastSyncAt: "2026-11-28T08:05:00.000Z",
    isSyncDelayed: false,
    ...overrides,
  };
}

describe("monitor-stats & audit-labels", () => {
  it("computes submission rate percentage accurately", () => {
    expect(computeSubmissionRate(0, 0)).toBe(0);
    expect(computeSubmissionRate(390, 450)).toBe(87);
    expect(computeSubmissionRate(400, 400)).toBe(100);
  });

  it("aggregates cumulative started and submitted counts across 5-minute buckets", () => {
    const startIso = "2026-11-28T08:00:00.000Z";
    const students: MonitorStudentRowDto[] = [
      makeStudent({
        studentId: "s-1",
        startedAt: "2026-11-28T08:01:00.000Z",
        submittedAt: "2026-11-28T08:12:00.000Z",
        attemptStatus: "submitted",
      }),
      makeStudent({
        studentId: "s-2",
        startedAt: "2026-11-28T08:07:00.000Z",
        submittedAt: null,
      }),
    ];

    const buckets = buildExamTimelineBuckets(students, startIso, 45);
    expect(buckets).toHaveLength(9); // 45 / 5 = 9 buckets
    expect(buckets[0]).toEqual({ label: "5p", startedCumulative: 1, submittedCumulative: 0 });
    expect(buckets[1]).toEqual({ label: "10p", startedCumulative: 2, submittedCumulative: 0 });
    expect(buckets[2]).toEqual({ label: "15p", startedCumulative: 2, submittedCumulative: 1 });
  });

  it("translates known audit action codes to Vietnamese labels", () => {
    expect(getAuditActionLabel("INCIDENT_EXTEND_TIME")).toBe("Gia hạn thời gian cá nhân");
    expect(getAuditActionLabel("UNKNOWN_ACTION")).toBe("UNKNOWN_ACTION");
  });
});
