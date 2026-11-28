import type { Config } from "@netlify/functions";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { examAttempts, examPlans } from "../../db/schema";
import { requireAdmin } from "./_shared/auth";
import { recordAuditLog } from "./_shared/audit";
import { getDb, type DbClient } from "./_shared/db";
import { getSubPath, HttpError, jsonError, jsonOk, parseJsonBody } from "./_shared/http";

export const config: Config = {
  path: "/api/admin/test-cleanup/*",
};

const deleteTestSchema = z.object({
  planId: z.string().uuid(),
  confirmPlanCode: z.string().trim().min(1),
  reason: z.string().trim().min(5, "Vui lòng nhập lý do xóa tối thiểu 5 ký tự."),
});

export function validateTestPlanDeletable(plan: {
  isTest: boolean;
  status: string;
  planCode: string;
}, confirmPlanCode: string) {
  if (!plan.isTest) {
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Không thể xóa bài thi của kỳ thi chính thức. Chức năng này chỉ áp dụng cho kế hoạch gắn nhãn thử nghiệm."
    );
  }
  if (plan.status === "archived") {
    throw new HttpError(403, "FORBIDDEN", "Kế hoạch thi đã lưu trữ, không thể xóa.");
  }
  if (confirmPlanCode !== plan.planCode) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Mã kế hoạch xác nhận không khớp. Vui lòng nhập chính xác mã kế hoạch."
    );
  }
}

export default async (req: Request): Promise<Response> => {
  try {
    const admin = await requireAdmin(req, ["admin"]);
    const subPath = getSubPath(req, "/api/admin/test-cleanup");
    const db = getDb();

    // GET /api/admin/test-cleanup/plans
    if (req.method === "GET" && subPath === "/plans") {
      const testPlans = await db
        .select()
        .from(examPlans)
        .where(
          and(
            eq(examPlans.isTest, true),
            ne(examPlans.status, "archived"),
            isNull(examPlans.deletedAt)
          )
        )
        .orderBy(desc(examPlans.createdAt));

      const attemptCounts = await db
        .select({
          planId: examAttempts.examPlanId,
          count: sql<number>`count(*)::int`,
        })
        .from(examAttempts)
        .where(isNull(examAttempts.deletedAt))
        .groupBy(examAttempts.examPlanId);
      const countMap = new Map(attemptCounts.map((c) => [c.planId, c.count]));

      return jsonOk({
        plans: testPlans.map((p) => ({
          id: p.id,
          planCode: p.planCode,
          name: p.name,
          roomName: p.roomName,
          status: p.status,
          attemptCount: countMap.get(p.id) ?? 0,
          createdAt: p.createdAt.toISOString(),
        })),
      });
    }

    // POST /api/admin/test-cleanup/delete
    if (req.method === "POST" && subPath === "/delete") {
      const body = await parseJsonBody<unknown>(req);
      const parsed = deleteTestSchema.safeParse(body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message ?? "Dữ liệu yêu cầu xóa không hợp lệ."
        );
      }

      const [plan] = await db
        .select()
        .from(examPlans)
        .where(and(eq(examPlans.id, parsed.data.planId), isNull(examPlans.deletedAt)))
        .limit(1);
      if (!plan) {
        throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
      }

      validateTestPlanDeletable(plan, parsed.data.confirmPlanCode);

      const deletedAttemptsCount = await db.transaction(async (tx) => {
        const deleted = await tx
          .update(examAttempts)
          .set({ deletedAt: new Date() })
          .where(and(eq(examAttempts.examPlanId, plan.id), isNull(examAttempts.deletedAt)))
          .returning({ id: examAttempts.id });

        await recordAuditLog(tx as unknown as DbClient, {
          actorId: admin.sub,
          action: "TEST_CLEANUP_DELETE",
          targetType: "exam_plan",
          targetId: plan.id,
          reason: parsed.data.reason,
          metadata: {
            planCode: plan.planCode,
            deletedAttemptsCount: deleted.length,
          },
        });

        return deleted.length;
      });

      return jsonOk({ deletedAttemptsCount });
    }

    throw new HttpError(404, "NOT_FOUND", "Đường dẫn API không tồn tại.");
  } catch (err) {
    return jsonError(err);
  }
};
