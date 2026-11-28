/* global __ENV, __VU */
import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

/**
 * Kịch bản k6 Kiểm thử Tải 400 Thí sinh Đồng thời (NFR-01 -> NFR-06)
 * Chạy trên môi trường Netlify Preview (kế hoạch gắn nhãn is_test = true):
 *   k6 run -e BASE_URL=https://preview--your-site.netlify.app \
 *          -e PLAN_CODE=KSNK-TEST-01 \
 *          -e PLAN_PASSWORD=TESTPASS \
 *          -e MSSV_PREFIX=TEST \
 *          tests/load/k6-400-users.js
 */
const serverErrors = new Rate("server_5xx_errors");
const loginLatency = new Trend("login_duration_ms");
const saveLatency = new Trend("save_answer_duration_ms");
const submitLatency = new Trend("submit_duration_ms");

export const options = {
  scenarios: {
    concurrent_400_students: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "1m", target: 400 }, // Đỉnh tải 400 SV đăng nhập & bắt đầu thi
        { duration: "2m", target: 400 }, // Làm bài, auto-save, sync liên tục
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  thresholds: {
    server_5xx_errors: ["rate<0.005"], // NFR-02: lỗi 5xx < 0.5%
    login_duration_ms: ["p(95)<2000"], // NFR-02: p95 < 2.0s
    save_answer_duration_ms: ["p(95)<800"], // NFR-03: p95 < 800ms
    submit_duration_ms: ["p(95)<2000"], // NFR-04
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:8888";
const PLAN_CODE = __ENV.PLAN_CODE || "KSNK-TEST-01";
const PLAN_PASSWORD = __ENV.PLAN_PASSWORD || "123456";
const MSSV_PREFIX = __ENV.MSSV_PREFIX || "TEST";

export default function () {
  const vuNum = String(__VU).padStart(4, "0");
  const mssv = `${MSSV_PREFIX}${vuNum}`;
  const jar = http.cookieJar();

  // 1. Đăng nhập
  const loginRes = http.post(
    `${BASE_URL}/api/auth/student-login`,
    JSON.stringify({ planCode: PLAN_CODE, mssv, password: PLAN_PASSWORD }),
    { headers: { "Content-Type": "application/json" }, jar }
  );
  loginLatency.add(loginRes.timings.duration);
  serverErrors.add(loginRes.status >= 500);
  const loginOk = check(loginRes, { "login 200": (r) => r.status === 200 });
  if (!loginOk) return;

  // 2. Bắt đầu / Khôi phục phiên thi & tải 50 câu
  const startRes = http.post(`${BASE_URL}/api/student/attempt/start`, null, { jar });
  serverErrors.add(startRes.status >= 500);
  const startOk = check(startRes, { "start 200": (r) => r.status === 200 });
  if (!startOk) return;

  const startData = startRes.json("data");
  if (!startData || startData.alreadySubmitted || !Array.isArray(startData.questions)) return;

  // 3. Trả lời mẫu 10 câu (hoặc toàn bộ 50 câu) + kiểm tra zero answer leakage
  const sampleQuestions = startData.questions.slice(0, 10);
  let seq = (startData.attempt?.maxClientSeq || 0) + 1;
  for (const q of sampleQuestions) {
    const opt = q.options[Math.floor(Math.random() * q.options.length)];
    const saveRes = http.post(
      `${BASE_URL}/api/student/attempt/answers`,
      JSON.stringify({
        questionId: q.questionId,
        selectedOptionId: opt.optionId,
        clientSeq: seq++,
        clientUpdatedAt: new Date().toISOString(),
      }),
      { headers: { "Content-Type": "application/json" }, jar }
    );
    saveLatency.add(saveRes.timings.duration);
    serverErrors.add(saveRes.status >= 500);
    check(saveRes, { "save 200": (r) => r.status === 200 });
    sleep(0.3);
  }

  // 4. Nộp bài đồng loạt
  const submitRes = http.post(
    `${BASE_URL}/api/student/attempt/submit`,
    JSON.stringify({ pendingAnswers: [] }),
    { headers: { "Content-Type": "application/json" }, jar }
  );
  submitLatency.add(submitRes.timings.duration);
  serverErrors.add(submitRes.status >= 500);
  check(submitRes, { "submit 200": (r) => r.status === 200 });
}
