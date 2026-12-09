import { beforeEach, describe, expect, it, vi } from "vitest";
import { examPlans, examPlanStudents, users } from "../../../db/schema";

const CURRENT_ADMIN_ID = "99999999-9999-4999-8999-999999999999";

const state = {
  existingAdminLookup: [] as Array<{
    id: string;
    username?: string | null;
    fullName?: string;
    role?: string;
  }>,
  updatedAdmins: [{ id: CURRENT_ADMIN_ID }, { id: "88888888-8888-4888-8888-888888888888" }],
  updatedPlans: [{ id: "11111111-1111-4111-8111-111111111111" }],
  updatedStudents: [
    { id: "22222222-2222-4222-8222-222222222222" },
    { id: "33333333-3333-4333-8333-333333333333" },
  ],
  planStudentCount: 15,
  lastUpdateMode: "admins" as "admins" | "students",
  deletedAdminPayload: null as Record<string, unknown> | null,
  auditCalls: [] as Array<{ action: string; targetId?: string | null }>,
};

function makeTxMock() {
  return {
    select: () => ({
      from: () => ({
        where: async () => [{ count: state.planStudentCount }],
      }),
    }),
    update: (table: unknown) => ({
      set: () => {
        const returningRows =
          table === examPlans
            ? state.updatedPlans
            : table === examPlanStudents
              ? []
              : table === users
                ? state.updatedAdmins.length > 0 && state.lastUpdateMode === "admins"
                  ? state.updatedAdmins
                  : state.updatedStudents
                : [];

        const whereResult = Object.assign(Promise.resolve([]), {
          returning: async () => returningRows,
        });

        return Object.assign(Promise.resolve([]), {
          where: () => whereResult,
        });
      },
    }),
  };
}

const mockState = state;

function makeDbMock() {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => mockState.existingAdminLookup,
        }),
      }),
    }),
    update: () => ({
      set: (vals: Record<string, unknown>) => ({
        where: async () => {
          mockState.deletedAdminPayload = vals;
          return [];
        },
      }),
    }),
    transaction: async <T>(fn: (tx: ReturnType<typeof makeTxMock>) => Promise<T>) => fn(makeTxMock()),
  };
}

vi.mock("../_shared/db", () => ({
  getDb: () => makeDbMock(),
}));

vi.mock("../_shared/auth", () => ({
  requireAdmin: async () => ({
    sub: CURRENT_ADMIN_ID,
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

import adminAccountsHandler, { createAdminAccountSchema } from "../admin-accounts";

describe("admin-accounts schema & handler", () => {
  beforeEach(() => {
    mockState.existingAdminLookup = [];
    mockState.updatedAdmins = [
      { id: CURRENT_ADMIN_ID },
      { id: "88888888-8888-4888-8888-888888888888" },
    ];
    mockState.updatedPlans = [{ id: "11111111-1111-4111-8111-111111111111" }];
    mockState.updatedStudents = [
      { id: "22222222-2222-4222-8222-222222222222" },
      { id: "33333333-3333-4333-8333-333333333333" },
    ];
    mockState.planStudentCount = 15;
    mockState.lastUpdateMode = "admins";
    mockState.deletedAdminPayload = null;
    mockState.auditCalls = [];
  });

  it("validates createAdminAccountSchema and rejects spaces or short passwords", () => {
    const valid = createAdminAccountSchema.safeParse({
      username: "admin-moi-01",
      fullName: "Quản trị viên mới",
      email: "admin2@bmu.edu.vn",
      role: "admin",
      password: "Password123",
    });
    expect(valid.success).toBe(true);

    const withSpaces = createAdminAccountSchema.safeParse({
      username: "admin moi",
      fullName: "Quản trị viên",
      role: "admin",
      password: "Password123",
    });
    expect(withSpaces.success).toBe(false);

    const shortPw = createAdminAccountSchema.safeParse({
      username: "admin-moi-02",
      fullName: "Quản trị viên",
      role: "proctor",
      password: "1234567",
    });
    expect(shortPw.success).toBe(false);
  });

  it("returns 400 VALIDATION_ERROR when current admin tries to lock themselves", async () => {
    const req = new Request(`https://example.com/api/admin/accounts/${CURRENT_ADMIN_ID}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });

    const res = await adminAccountsHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns 409 CONFLICT when creating a duplicate admin username", async () => {
    mockState.existingAdminLookup = [{ id: "existing-id" }];

    const req = new Request("https://example.com/api/admin/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "admin-trandinhhiep",
        fullName: "Admin Trùng",
        role: "admin",
        password: "NewPassword123",
      }),
    });

    const res = await adminAccountsHandler(req);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };

    expect(res.status).toBe(409);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("CONFLICT");
  });

  it("returns 200 on reset-all-admins with updatedCount and plainPassword", async () => {
    mockState.lastUpdateMode = "admins";

    const req = new Request("https://example.com/api/admin/accounts/reset-all-admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: "AdminAllReset2026" }),
    });

    const res = await adminAccountsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { updatedCount: number; plainPassword: string };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.updatedCount).toBe(2);
    expect(body.data.plainPassword).toBe("AdminAllReset2026");
  });

  it("returns 200 on reset-all-students with updatedPlansCount and updatedStudentsCount", async () => {
    mockState.lastUpdateMode = "students";

    const req = new Request("https://example.com/api/admin/accounts/reset-all-students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: "BMU2026" }),
    });

    const res = await adminAccountsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { updatedPlansCount: number; updatedStudentsCount: number; plainPassword: string };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.updatedPlansCount).toBe(1);
    expect(body.data.updatedStudentsCount).toBe(2);
    expect(body.data.plainPassword).toBe("BMU2026");
  });

  it("blocks self-deletion with 400 and returns 404 when admin account does not exist", async () => {
    const selfReq = new Request(`https://example.com/api/admin/accounts/${CURRENT_ADMIN_ID}`, {
      method: "DELETE",
    });
    const selfRes = await adminAccountsHandler(selfReq);
    const selfBody = (await selfRes.json()) as { ok: boolean; error: { code: string } };
    expect(selfRes.status).toBe(400);
    expect(selfBody.error.code).toBe("VALIDATION_ERROR");

    mockState.existingAdminLookup = [];
    const otherId = "88888888-8888-4888-8888-888888888888";
    const missingReq = new Request(`https://example.com/api/admin/accounts/${otherId}`, {
      method: "DELETE",
    });
    const missingRes = await adminAccountsHandler(missingReq);
    expect(missingRes.status).toBe(404);
  });

  it("soft-deletes another admin account and records ADMIN_ACCOUNT_DELETE audit", async () => {
    const otherId = "88888888-8888-4888-8888-888888888888";
    mockState.existingAdminLookup = [
      { id: otherId, username: "admin_phu", fullName: "Admin Phụ", role: "admin" },
    ];

    const req = new Request(`https://example.com/api/admin/accounts/${otherId}`, {
      method: "DELETE",
    });
    const res = await adminAccountsHandler(req);
    const body = (await res.json()) as {
      ok: boolean;
      data: { deleted: boolean; accountId: string };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data).toEqual({ deleted: true, accountId: otherId });
    expect(mockState.deletedAdminPayload?.isActive).toBe(false);
    expect(mockState.deletedAdminPayload?.deletedAt).toBeInstanceOf(Date);
    expect(mockState.auditCalls).toEqual([{ action: "ADMIN_ACCOUNT_DELETE", targetId: otherId }]);
  });
});
