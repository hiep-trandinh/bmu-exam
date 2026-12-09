import type { Config } from "@netlify/functions";
import { and, eq, isNull } from "drizzle-orm";
import { examPlans, exams } from "../../db/schema";
import { checkExamShiftWindow } from "../../src/shared/exam-engine";
import { getDb } from "./_shared/db";
import { HttpError, jsonError, jsonOk } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/plan-info",
};

export function resolvePublicPlanAvailability(
  plan: {
    status: string;
    scheduledStartAt: Date | null;
    scheduledEndAt: Date | null;
    hasSnapshot: boolean;
  },
  now: Date = new Date()
): { canLoginNow: boolean; statusNotice: string } {
  if (plan.status === "paused") {
    return {
      canLoginNow: true,
      statusNotice: "Ca thi đang tạm dừng bởi giám thị. Bạn có thể đăng nhập phòng chờ.",
    };
  }
  if (plan.status === "completed" || plan.status === "archived") {
    return {
      canLoginNow: false,
      statusNotice: "Ca thi đã kết thúc.",
    };
  }
  if (plan.status === "draft" || plan.status === "ready") {
    return {
      canLoginNow: false,
      statusNotice: "Phòng thi đang chuẩn bị, vui lòng chờ giám thị mở ca thi.",
    };
  }
  if (plan.status === "scheduled" && !plan.hasSnapshot) {
    return {
      canLoginNow: false,
      statusNotice: "Phòng thi chưa sẵn sàng dữ liệu đề thi, vui lòng chờ giám thị.",
    };
  }

  const windowCheck = checkExamShiftWindow(
    {
      status: plan.status,
      scheduledStartAt: plan.scheduledStartAt,
      scheduledEndAt: plan.scheduledEndAt,
    },
    now
  );
  if (!windowCheck.allowed) {
    return {
      canLoginNow: false,
      statusNotice: windowCheck.message ?? "Ngoài khung giờ mở ca thi.",
    };
  }

  return {
    canLoginNow: true,
    statusNotice: "Phòng thi đang mở — Vui lòng nhập MSSV và mật khẩu để vào thi.",
  };
}

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const url = new URL(req.url);
    const planCode = (url.searchParams.get("plan") ?? "").trim();
    if (!planCode) {
      throw new HttpError(400, "VALIDATION_ERROR", "Thiếu mã kế hoạch thi (plan).");
    }

    const db = getDb();
    const [planRow] = await db
      .select({
        planCode: examPlans.planCode,
        name: examPlans.name,
        roomName: examPlans.roomName,
        durationMinutes: examPlans.durationMinutes,
        status: examPlans.status,
        scheduledStartAt: examPlans.scheduledStartAt,
        scheduledEndAt: examPlans.scheduledEndAt,
        examSnapshot: examPlans.examSnapshot,
        examId: examPlans.examId,
      })
      .from(examPlans)
      .where(and(eq(examPlans.planCode, planCode), isNull(examPlans.deletedAt)))
      .limit(1);

    if (!planRow) {
      throw new HttpError(404, "NOT_FOUND", `Không tìm thấy kế hoạch thi "${planCode}".`);
    }

    let totalQuestions = planRow.examSnapshot?.totalQuestions ?? 0;
    if (!totalQuestions) {
      const [examRow] = await db
        .select({ totalQuestions: exams.totalQuestions })
        .from(exams)
        .where(eq(exams.id, planRow.examId))
        .limit(1);
      totalQuestions = examRow?.totalQuestions ?? 50;
    }

    const availability = resolvePublicPlanAvailability({
      status: planRow.status,
      scheduledStartAt: planRow.scheduledStartAt,
      scheduledEndAt: planRow.scheduledEndAt,
      hasSnapshot: Boolean(planRow.examSnapshot),
    });

    return jsonOk({
      plan: {
        planCode: planRow.planCode,
        name: planRow.name,
        roomName: planRow.roomName,
        durationMinutes: planRow.durationMinutes,
        totalQuestions,
        status: planRow.status,
        scheduledStartAt: planRow.scheduledStartAt?.toISOString() ?? null,
        scheduledEndAt: planRow.scheduledEndAt?.toISOString() ?? null,
        canLoginNow: availability.canLoginNow,
        statusNotice: availability.statusNotice,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
};
