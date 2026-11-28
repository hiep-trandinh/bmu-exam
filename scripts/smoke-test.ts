/**
 * Smoke Test tự động sau khi deploy Netlify Preview hoặc Production (chỉ đọc, không tạo dữ liệu giả).
 * Cách chạy:
 *   BASE_URL=https://your-site.netlify.app npm run test:smoke
 *   (Tùy chọn kiểm tra login Admin read-only: SMOKE_ADMIN_USERNAME=... SMOKE_ADMIN_PASSWORD=...)
 */
async function assertCheck(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
  } catch (err) {
    console.error(`[FAIL] ${name}:`, err instanceof Error ? err.message : err);
    throw err;
  }
}

async function main() {
  const baseUrl = (process.env.BASE_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) {
    throw new Error("Vui lòng truyền BASE_URL (ví dụ: BASE_URL=https://ksnk-thi.netlify.app).");
  }

  console.log(`Bắt đầu Smoke Test tại: ${baseUrl}`);

  await assertCheck("GET /thi trả về HTML 200", async () => {
    const res = await fetch(`${baseUrl}/thi`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    if (!html.includes("KSNK-THI")) throw new Error("Không thấy tiêu đề ứng dụng KSNK-THI.");
  });

  await assertCheck("GET /admin trả về HTML 200", async () => {
    const res = await fetch(`${baseUrl}/admin`);
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  });

  await assertCheck("GET /api/health xác nhận kết nối Database & JWT", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = (await res.json()) as {
      ok?: boolean;
      data?: { status?: string; dbConnected?: boolean; latestMigration?: string | null };
    };
    if (res.status !== 200 || !body.ok || !body.data?.dbConnected) {
      throw new Error(`Health check lỗi (${res.status}): ${JSON.stringify(body)}`);
    }
    console.log(`       -> env=${JSON.stringify(body.data)}`);
  });

  await assertCheck("GET /api/admin/students không cookie bị chặn 401", async () => {
    const res = await fetch(`${baseUrl}/api/admin/students`);
    if (res.status !== 401) throw new Error(`Kỳ vọng 401, nhận được ${res.status}`);
  });

  await assertCheck("GET /api/student/attempt/result không cookie bị chặn 401", async () => {
    const res = await fetch(`${baseUrl}/api/student/attempt/result`);
    if (res.status !== 401) throw new Error(`Kỳ vọng 401, nhận được ${res.status}`);
  });

  await assertCheck("POST /api/auth/admin-login sai mật khẩu trả 401 (không 500)", async () => {
    const res = await fetch(`${baseUrl}/api/auth/admin-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "__smoke_nonexistent__", password: "invalid" }),
    });
    if (res.status !== 401) throw new Error(`Kỳ vọng 401, nhận được ${res.status}`);
  });

  const adminUser = process.env.SMOKE_ADMIN_USERNAME;
  const adminPass = process.env.SMOKE_ADMIN_PASSWORD;
  if (adminUser && adminPass) {
    await assertCheck("Admin login -> GET /api/admin/plans -> logout (read-only)", async () => {
      const loginRes = await fetch(`${baseUrl}/api/auth/admin-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUser, password: adminPass }),
      });
      if (loginRes.status !== 200) throw new Error(`Admin login thất bại: ${loginRes.status}`);
      const cookie = loginRes.headers.get("set-cookie")?.split(";")[0] ?? "";
      const plansRes = await fetch(`${baseUrl}/api/admin/plans`, {
        headers: { cookie },
      });
      if (plansRes.status !== 200) throw new Error(`GET /api/admin/plans thất bại: ${plansRes.status}`);
      await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ scope: "admin" }),
      });
    });
  }

  console.log("Tất cả Smoke Tests đều ĐẠT.");
}

main().catch((err) => {
  console.error("Smoke Test thất bại:", err);
  process.exit(1);
});
