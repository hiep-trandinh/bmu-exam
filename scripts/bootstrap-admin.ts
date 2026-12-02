import { ensureAdminAccount, loadLocalEnvFiles } from "./lib/admin-tools.ts";

/**
 * Tạo tài khoản Admin đầu tiên từ biến môi trường (chạy thủ công bởi kỹ thuật viên).
 * Không tự động chạy khi build/deploy và không tạo dữ liệu mẫu.
 */
async function main() {
  loadLocalEnvFiles();
  const databaseUrl = process.env.DATABASE_URL ?? process.env.NETLIFY_DATABASE_URL ?? "";
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim() ?? "";
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? "";
  const fullName = process.env.BOOTSTRAP_ADMIN_FULLNAME?.trim() || "Quản trị viên Hệ thống";

  const status = await ensureAdminAccount({
    databaseUrl,
    username,
    password,
    fullName,
  });

  if (status === "already_exists") {
    console.log(`Tài khoản quản trị '${username}' đã tồn tại.`);
  } else {
    console.log(`Đã tạo tài khoản quản trị '${username}' thành công.`);
  }
}

main().catch((error) => {
  console.error("Lỗi tạo tài khoản Admin:", error);
  process.exit(1);
});
