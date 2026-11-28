/**
 * Script Kiểm thử Tải Đồng thời bằng Node.js (không cần cài thêm công cụ ngoài)
 * Cách chạy trên môi trường Preview/Test:
 *   BASE_URL=https://preview--site.netlify.app PLAN_CODE=KSNK-TEST PLAN_PASSWORD=123456 CONCURRENCY=400 npm run test:load
 */
interface LatencyStat {
  durations: number[];
  errors5xx: number;
  total: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function runSingleStudent(
  baseUrl: string,
  planCode: string,
  password: string,
  mssv: string,
  stats: { login: LatencyStat; save: LatencyStat; submit: LatencyStat }
) {
  let cookieHeader = "";

  const t0 = performance.now();
  const loginRes = await fetch(`${baseUrl}/api/auth/student-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planCode, mssv, password }),
  });
  stats.login.total++;
  stats.login.durations.push(performance.now() - t0);
  if (loginRes.status >= 500) stats.login.errors5xx++;
  if (!loginRes.ok) return;

  const setCookie = loginRes.headers.get("set-cookie");
  if (setCookie) {
    cookieHeader = setCookie.split(";")[0];
  }

  const startRes = await fetch(`${baseUrl}/api/student/attempt/start`, {
    method: "POST",
    headers: cookieHeader ? { cookie: cookieHeader } : {},
  });
  if (!startRes.ok) return;
  const startJson = (await startRes.json()) as {
    data?: {
      alreadySubmitted?: boolean;
      attempt?: { maxClientSeq?: number };
      questions?: Array<{ questionId: string; options: Array<{ optionId: string }> }>;
    };
  };
  const questions = startJson.data?.questions ?? [];
  if (startJson.data?.alreadySubmitted || questions.length === 0) return;

  let seq = (startJson.data?.attempt?.maxClientSeq ?? 0) + 1;
  for (const q of questions.slice(0, 5)) {
    const opt = q.options[0];
    const ts = performance.now();
    const saveRes = await fetch(`${baseUrl}/api/student/attempt/answers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
      },
      body: JSON.stringify({
        questionId: q.questionId,
        selectedOptionId: opt.optionId,
        clientSeq: seq++,
        clientUpdatedAt: new Date().toISOString(),
      }),
    });
    stats.save.total++;
    stats.save.durations.push(performance.now() - ts);
    if (saveRes.status >= 500) stats.save.errors5xx++;
  }

  const tSub = performance.now();
  const subRes = await fetch(`${baseUrl}/api/student/attempt/submit`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
    },
    body: JSON.stringify({ pendingAnswers: [] }),
  });
  stats.submit.total++;
  stats.submit.durations.push(performance.now() - tSub);
  if (subRes.status >= 500) stats.submit.errors5xx++;
}

async function main() {
  const baseUrl = process.env.BASE_URL;
  const planCode = process.env.PLAN_CODE;
  const password = process.env.PLAN_PASSWORD;
  const prefix = process.env.MSSV_PREFIX || "TEST";
  const concurrency = Number(process.env.CONCURRENCY || "400");

  if (!baseUrl || !planCode || !password) {
    console.log(
      "Hướng dẫn chạy: BASE_URL=https://... PLAN_CODE=... PLAN_PASSWORD=... CONCURRENCY=400 npm run test:load"
    );
    return;
  }

  const stats = {
    login: { durations: [] as number[], errors5xx: 0, total: 0 },
    save: { durations: [] as number[], errors5xx: 0, total: 0 },
    submit: { durations: [] as number[], errors5xx: 0, total: 0 },
  };

  console.log(`Bắt đầu mô phỏng ${concurrency} thí sinh đồng thời tại ${baseUrl}...`);
  await Promise.all(
    Array.from({ length: concurrency }, (_, i) => {
      const mssv = `${prefix}${String(i + 1).padStart(4, "0")}`;
      return runSingleStudent(baseUrl, planCode, password, mssv, stats).catch(() => undefined);
    })
  );

  for (const [name, s] of Object.entries(stats)) {
    const sorted = [...s.durations].sort((a, b) => a - b);
    console.log(
      `[${name}] total=${s.total}, 5xx=${s.errors5xx}, p95=${percentile(sorted, 95).toFixed(0)}ms`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
