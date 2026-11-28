import bcrypt from "bcryptjs";
import { neon } from "@neondatabase/serverless";

/**
 * Tạo tài khoản Admin đầu tiên từ biến môi trường (chạy thủ công bởi kỹ thuật viên).
 * Không tự động chạy khi build/deploy và không tạo dữ liệu mẫu.
 */
async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const fullName = process.env.BOOTSTRAP_ADMIN_FULLNAME?.trim() || "Quản trị viên Hệ thống";

  if (!databaseUrl) {
    throw new Error("Thiếu DATABASE_URL.");
  }
  if (!username || !password || password.length < 8) {
    throw new Error(
      "Vui lòng cung cấp BOOTSTRAP_ADMIN_USERNAME và BOOTSTRAP_ADMIN_PASSWORD (>= 8 ký tự)."
    );
  }

  const sql = neon(databaseUrl);
  const existing = (await sql`
    SELECT id FROM users WHERE username = ${username} AND deleted_at IS NULL LIMIT 1
  `) as Array<{ id: string }>;

  if (existing.length > 0) {
    console.log(`Tài khoản quản trị '${username}' đã tồn tại.`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await sql`
    INSERT INTO users (username, full_name, role, password_hash, is_active)
    VALUES (${username}, ${fullName}, 'admin', ${passwordHash}, TRUE)
  `;
  console.log(`Đã tạo tài khoản quản trị '${username}' thành công.`);
}

main().catch((error) => {
  console.error("Lỗi tạo tài khoản Admin:", error);
  process.exit(1);
});
