import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  ensureAdminAccount,
  loadLocalEnvFiles,
  normalizeAndValidateDatabaseUrl,
  parseCliArgs,
  runMigrations,
} from "./lib/admin-tools.ts";

/**
 * Auto-tool thiết lập nhanh Database Migration + Tài khoản Admin đầu tiên.
 */
async function main() {
  loadLocalEnvFiles();
  const args = parseCliArgs(process.argv.slice(2));
  const rl = readline.createInterface({ input, output });

  try {
    let rawDbUrl =
      args.databaseUrl?.trim() ||
      process.env.DATABASE_URL?.trim() ||
      process.env.NETLIFY_DATABASE_URL?.trim() ||
      "";

    let databaseUrl = "";
    if (rawDbUrl) {
      try {
        databaseUrl = normalizeAndValidateDatabaseUrl(rawDbUrl);
      } catch (err) {
        console.warn(`Cảnh báo: ${err instanceof Error ? err.message : String(err)}`);
        rawDbUrl = "";
      }
    }

    if (!databaseUrl) {
      if (!input.isTTY) {
        throw new Error("Thiếu DATABASE_URL (hoặc GitHub Secret DATABASE_URL chưa được cấu hình).");
      }
      const answered = await rl.question(
        "Dán chuỗi kết nối PostgreSQL thật (postgresql://... hoặc lệnh psql '...'): "
      );
      databaseUrl = normalizeAndValidateDatabaseUrl(answered);
    }

    let username = args.username?.trim() || process.env.BOOTSTRAP_ADMIN_USERNAME?.trim() || "";
    if (!username) {
      if (!input.isTTY) {
        throw new Error("Thiếu username (--username=... hoặc BOOTSTRAP_ADMIN_USERNAME).");
      }
      username = (await rl.question("Nhập tên đăng nhập Admin (VD: admin): ")).trim();
    }

    let password = args.password || process.env.BOOTSTRAP_ADMIN_PASSWORD || "";
    if (!password) {
      if (!input.isTTY) {
        throw new Error("Thiếu BOOTSTRAP_ADMIN_PASSWORD trong biến môi trường / GitHub Secrets.");
      }
      password = await rl.question("Nhập mật khẩu Admin (>= 8 ký tự): ");
    }

    const fullName =
      args.fullname?.trim() ||
      process.env.BOOTSTRAP_ADMIN_FULLNAME?.trim() ||
      "Quản trị viên Hệ thống";

    console.log("\n[1/2] Đang kiểm tra và chạy Database Migration...");
    await runMigrations(databaseUrl);

    console.log(`[2/2] Đang khởi tạo tài khoản Admin '${username}'...`);
    const result = await ensureAdminAccount({
      databaseUrl,
      username,
      password,
      fullName,
      updatePasswordIfExists: args.reset,
    });

    if (result === "created") {
      console.log(`Hoàn tất! Đã tạo tài khoản Admin '${username}'.`);
    } else if (result === "updated") {
      console.log(`Hoàn tất! Đã cập nhật mật khẩu cho tài khoản Admin '${username}'.`);
    } else {
      console.log(
        `Tài khoản '${username}' đã tồn tại. Thêm cờ --reset nếu muốn đặt lại mật khẩu.`
      );
    }
  } finally {
    rl.close();
  }
}

main().catch((error) => {
  console.error("Thiết lập Admin thất bại:", error instanceof Error ? error.message : error);
  process.exit(1);
});
