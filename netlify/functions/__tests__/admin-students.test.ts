import { beforeEach, describe, expect, it, vi } from "vitest";
import { examAttempts, examPlanStudents, users } from "../../../db/schema";

const STUDENT_1_ID = "11111111-1111-4111-8111-111111111111";
const STUDENT_2_ID = "22222222-2222-4222-8222-222222222222";

const state = {
  existingStudents: [] as Array<{ id: string; mssv: string | null; fullName: string }>,
  activeAttempts: [] as Array<{ studentId: string }>,
  activePlanAssignments: [] as Array<{ studentId: string }>,
  pendingAssignments: [] as Array<{ id: string }>,
  updatedUsersCalled: false,
  deletedAssignmentsCalled: false,
  insertedValues: null as Record<string, unknown> | null,
  txInsertedPayloads: [] as Array<Record<string, unknown>>,
  txUpdatedPayloads: [] as Array<Record<string, unknown>>,
  auditCalls: [] as Array<{ action: string; targetId?: string | null }>,
};

function makeDbMock() {
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === users) {
          return {
            where: () =>
              Object.assign(Promise.resolve(state.existingStudents), {
                limit: async () => state.existingStudents,
              }),
          };
        }
        if (table === examAttempts) {
          return {
            where: async () => state.activeAttempts,
          };
        }
        if (table === examPlanStudents) {
          return {
            innerJoin: () => ({
              where: async () => state.activePlanAssignments,
            }),
          };
        }
        return { where: async () => [] };
      },
    }),
    insert: () => ({
      values: (vals: Record<string, unknown>) => {
        state.insertedValues = vals;
        return {
          returning: async () => [
            {
              id: STUDENT_1_ID,
              mssv: String(vals.mssv ?? ""),
              fullName: String(vals.fullName ?? ""),
              className: (vals.className as string | null) ?? null,
              email: (vals.email as string | null) ?? null,
              isActive: true,
              passwordHash: (vals.passwordHash as string | null) ?? null,
              createdAt: new Date("2026-12-09T00:00:00Z"),
            },
          ],
        };
      },
    }),
    transaction: async <T>(
      fn: (tx: {
        update: () => { set: (vals: Record<string, unknown>) => { where: () => Promise<unknown[]> } };
        insert: () => { values: (vals: Record<string, unknown>) => Promise<unknown[]> };
        select: () => {
          from: () => {
            where: () => Promise<Array<{ id: string; mssv: string | null }>>;
            innerJoin: () => { where: () => Promise<Array<{ id: string }>> };
          };
        };
        delete: () => { where: () => Promise<unknown[]> };
      }) => Promise<T>
    ) =>
      fn({
        update: () => ({
          set: (vals: Record<string, unknown>) => ({
            where: async () => {
              state.updatedUsersCalled = true;
              state.txUpdatedPayloads.push(vals);
              return [];
            },
          }),
        }),
        insert: () => ({
          values: async (vals: Record<string, unknown>) => {
            state.txInsertedPayloads.push(vals);
            return [];
          },
        }),
        select: () => ({
          from: () => ({
            where: async () => state.existingStudents,
            innerJoin: () => ({
              where: async () => state.pendingAssignments,
            }),
          }),
        }),
        delete: () => ({
          where: async () => {
            state.deletedAssignmentsCalled = true;
            return [];
          },
        }),
      }),
  };
}

vi.mock("../_shared/db", () => ({
  getDb: () => makeDbMock(),
}));

vi.mock("../_shared/auth", () => ({
  requireAdmin: async () => ({
    sub: "99999999-9999-4999-8999-999999999999",
    role: "admin",
    fullName: "Admin Chinh",
    username: "admin-trandinhhiep",
  }),
}));

vi.mock("../_shared/audit", () => ({
  recordAuditLog: vi.fn(async (_db: unknown, entry: { action: string; targetId?: string | null }) => {
    state.auditCalls.push({ action: entry.action, targetId: entry.targetId });
  }),
}));

import adminStudentsHandler, {
  bulkDeleteStudentsSchema,
  createStudentSchema,
} from "../admin-students";

describe("admin-students create, delete & bulk-delete", () => {
  beforeEach(() => {
    state.existingStudents = [
      { id: STUDENT_1_ID, mssv: "0012345", fullName: "Nguyễn Văn A" },
      { id: STUDENT_2_ID, mssv: "0012346", fullName: "Trần Thị B" },
    ];
    state.activeAttempts = [];
    state.activePlanAssignments = [];
    state.pendingAssignments = [{ id: "aaaa1111-1111-4111-8111-111111111111" }];
    state.updatedUsersCalled = false;
    state.deletedAssignmentsCalled = false;
    state.insertedValues = null;
    state.txInsertedPayloads = [];
    state.txUpdatedPayloads = [];
    state.auditCalls = [];
  });

  it("validates createStudentSchema optional password (>= 4 chars when provided)", () => {
    expect(
      createStudentSchema.safeParse({
        mssv: "0012345",
        fullName: "Nguyễn Văn A",
        password: "",
      }).success
    ).toBe(true);

    expect(
      createStudentSchema.safeParse({
        mssv: "0012345",
        fullName: "Nguyễn Văn A",
        password: "123",
      }).success
    ).toBe(false);

    expect(
      createStudentSchema.safeParse({
        mssv: "0012345",
        fullName: "Nguyễn Văn A",
        password: "sv2026",
      }).success
    ).toBe(true);
  });

  it("creates student with hashed password and returns hasPassword: true", async () => {
    state.existingStudents = [];

    const req = new Request("https://example.com/api/admin/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mssv: "0099999",
        fullName: "Lê Văn C",
        className: "Y23",
        password: "SV2026",
      }),
    });

    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { student: { mssv: string; hasPassword: boolean; passwordHash?: unknown } };
    };

    expect(res.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.data.student.mssv).toBe("0099999");
    expect(body.data.student.hasPassword).toBe(true);
    expect(body.data.student.passwordHash).toBeUndefined();
    expect(typeof state.insertedValues?.passwordHash).toBe("string");
    expect(state.insertedValues?.passwordHash).not.toBe("SV2026");
  });

  it("validates bulkDeleteStudentsSchema", () => {
    expect(bulkDeleteStudentsSchema.safeParse({ studentIds: [] }).success).toBe(false);
    expect(bulkDeleteStudentsSchema.safeParse({ studentIds: ["not-a-uuid"] }).success).toBe(false);
    expect(
      bulkDeleteStudentsSchema.safeParse({ studentIds: [STUDENT_1_ID, STUDENT_2_ID] }).success
    ).toBe(true);
  });

  it("returns 404 NOT_FOUND when deleting a non-existent student", async () => {
    state.existingStudents = [];

    const req = new Request(`https://example.com/api/admin/students/${STUDENT_1_ID}`, {
      method: "DELETE",
    });
    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(404);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("returns 409 CONFLICT when student is in an active or paused exam", async () => {
    state.existingStudents = [{ id: STUDENT_1_ID, mssv: "0012345", fullName: "Nguyễn Văn A" }];
    state.activePlanAssignments = [{ studentId: STUDENT_1_ID }];

    const req = new Request(`https://example.com/api/admin/students/${STUDENT_1_ID}`, {
      method: "DELETE",
    });
    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string; message: string } };

    expect(res.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toContain("0012345");
    expect(state.updatedUsersCalled).toBe(false);
  });

  it("soft-deletes a single student and cleans pending assignments", async () => {
    state.existingStudents = [{ id: STUDENT_1_ID, mssv: "0012345", fullName: "Nguyễn Văn A" }];

    const req = new Request(`https://example.com/api/admin/students/${STUDENT_1_ID}`, {
      method: "DELETE",
    });
    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { deleted: boolean; studentId: string };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toEqual({ deleted: true, studentId: STUDENT_1_ID });
    expect(state.updatedUsersCalled).toBe(true);
    expect(state.deletedAssignmentsCalled).toBe(true);
    expect(state.auditCalls).toEqual([{ action: "STUDENT_DELETE", targetId: STUDENT_1_ID }]);
  });

  it("bulk soft-deletes selected students and records STUDENT_BULK_DELETE audit", async () => {
    const req = new Request("https://example.com/api/admin/students/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentIds: [STUDENT_1_ID, STUDENT_2_ID] }),
    });
    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { deletedCount: number; deletedIds: string[] };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.deletedCount).toBe(2);
    expect(body.data.deletedIds).toEqual([STUDENT_1_ID, STUDENT_2_ID]);
    expect(state.auditCalls).toEqual([{ action: "STUDENT_BULK_DELETE", targetId: null }]);
  });

  it("imports students with optional passwords and preserves existing passwords when omitted", async () => {
    state.existingStudents = [{ id: STUDENT_1_ID, mssv: "0012345", fullName: "Nguyễn Văn A" }];

    const req = new Request("https://example.com/api/admin/students/import-commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        updateExisting: true,
        rows: [
          {
            rowNumber: 2,
            mssv: "0012345",
            fullName: "Nguyễn Văn A Updated",
            className: "Y23",
            email: null,
            password: "",
          },
          {
            rowNumber: 3,
            mssv: "0099998",
            fullName: "Phạm Thị D",
            className: "Y24",
            email: "d@bmu.edu.vn",
            password: "ImportPass2026",
          },
        ],
      }),
    });

    const res = await adminStudentsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { insertedCount: number; updatedCount: number; skippedCount: number };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toEqual({ insertedCount: 1, updatedCount: 1, skippedCount: 0 });
    expect(state.txUpdatedPayloads[0]).not.toHaveProperty("passwordHash");
    expect(typeof state.txInsertedPayloads[0]?.passwordHash).toBe("string");
    expect(state.txInsertedPayloads[0]?.passwordHash).not.toBe("ImportPass2026");
  });
});
