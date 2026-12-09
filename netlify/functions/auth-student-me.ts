import type { Config } from "@netlify/functions";
import { and, eq, isNull } from "drizzle-orm";
import { examAttempts, examPlans } from "../../db/schema";
import { requireStudent } from "./_shared/auth";
import { getDb } from "./_shared/db";
import { HttpError, jsonError, jsonOk } from "./_shared/http";

export const config: Config = {
  path: "/api/auth/student-me",
};

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") {
    return jsonError(new HttpError(405, "METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ."));
  }

  try {
    const student = await requireStudent(req);
    const db = getDb();

    const [planRow] = await db
      .select()
      .from(examPlans)
      .where(and(eq(examPlans.id, student.planId), isNull(examPlans.deletedAt)))
      .limit(1);

    if (!planRow) {
      throw new HttpError(404, "NOT_FOUND", "Không tìm thấy kế hoạch thi.");
    }

    const [attemptRow] = await db
      .select({ id: examAttempts.id, status: examAttempts.status })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.examPlanId, planRow.id),
          eq(examAttempts.studentId, student.sub),
          isNull(examAttempts.deletedAt)
        )
      )
      .limit(1);

    const attemptState = !attemptRow
      ? "not_started"
      : attemptRow.status === "in_progress"
        ? "in_progress"
        : "completed";

    return jsonOk({
      student: {
        id: student.sub,
        mssv: student.mssv,
        fullName: student.fullName,
        className: student.className,
      },
      plan: {
        id: planRow.id,
        planCode: planRow.planCode,
        name: planRow.name,
        roomName: planRow.roomName,
        durationMinutes: planRow.durationMinutes,
        totalQuestions: planRow.examSnapshot?.totalQuestions ?? 50,
        status: planRow.status,
        scheduledStartAt: planRow.scheduledStartAt?.toISOString() ?? null,
        scheduledEndAt: planRow.scheduledEndAt?.toISOString() ?? null,
      },
      attemptState,
    });
  } catch (err) {
    return jsonError(err);
  }
};
