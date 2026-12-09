export const AUDIT_ACTION_LABELS: Record<string, string> = {
  STUDENT_CREATE: "Thêm sinh viên",
  STUDENT_UPDATE: "Cập nhật sinh viên",
  STUDENT_DELETE: "Xóa tài khoản sinh viên",
  STUDENT_BULK_DELETE: "Xóa hàng loạt tài khoản sinh viên",
  STUDENT_IMPORT: "Import sinh viên Excel",
  EXAM_CREATE: "Tạo đề thi",
  EXAM_IMPORT_QUESTIONS: "Import câu hỏi Excel",
  PLAN_CREATE: "Tạo kế hoạch thi",
  PLAN_UPDATE: "Cập nhật kế hoạch thi",
  PLAN_CLONE: "Nhân bản kế hoạch thi",
  PLAN_BULK_ADD_STUDENTS: "Thêm hàng loạt SV vào kế hoạch thi",
  PLAN_PASSWORD_UPDATE: "Đổi mật khẩu kế hoạch thi",
  PLAN_TRANSITION: "Chuyển trạng thái kế hoạch",
  INCIDENT_ADD_STUDENT: "Bổ sung SV khi đang thi",
  INCIDENT_RESET_SESSION: "Mở khóa phiên / Cấp lại MK SV",
  INCIDENT_EXTEND_TIME: "Gia hạn thời gian cá nhân",
  VIOLATION_ACKNOWLEDGE: "Ghi chú / Lập biên bản vi phạm",
  TEST_CLEANUP_DELETE: "Xóa bài thi thử nghiệm",
  ADMIN_ACCOUNT_CREATE: "Cấp thêm tài khoản Admin/Giám thị",
  ADMIN_ACCOUNT_UPDATE: "Cập nhật tài khoản Admin/Giám thị",
  ADMIN_ACCOUNT_DELETE: "Xóa tài khoản Admin/Giám thị",
  ADMIN_BULK_RESET_PASSWORDS: "Cấp lại mật khẩu toàn bộ Admin",
  STUDENT_BULK_RESET_PASSWORDS: "Cấp lại mật khẩu toàn bộ Sinh viên",
};

export function getAuditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}
