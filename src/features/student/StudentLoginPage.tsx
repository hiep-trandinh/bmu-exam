import { useState, type FormEvent } from "react";
import { Eye, EyeOff, GraduationCap, KeyRound, UserCheck } from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import type { StudentSessionInfoDto } from "../../shared/types";

interface StudentLoginPageProps {
  initialPlanCode: string;
  onSuccess: (session: StudentSessionInfoDto) => void;
}

export function StudentLoginPage({ initialPlanCode, onSuccess }: StudentLoginPageProps) {
  const [mssv, setMssv] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await apiRequest<StudentSessionInfoDto>("/api/auth/student-login", {
        method: "POST",
        body: JSON.stringify({
          planCode: initialPlanCode.trim() || undefined,
          mssv: mssv.trim(),
          password,
        }),
      });
      onSuccess(session);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Đăng nhập thất bại.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-teal-900 via-teal-800 to-slate-900 px-4 py-6 sm:py-8">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 mb-3">
            <GraduationCap className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">THI TRẮC NGHIỆM</h1>
          <p className="text-sm text-slate-500 mt-1">
            Kiểm soát nhiễm khuẩn cơ bản – Khối ngành Sức khỏe
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Mã số sinh viên (MSSV) *
            </label>
            <div className="relative">
              <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="username"
                value={mssv}
                onChange={(e) => setMssv(e.target.value)}
                placeholder="Nhập đúng MSSV của bạn"
                className="w-full pl-10 pr-3 py-2.5 rounded-lg border border-slate-300 text-base sm:text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Mật khẩu đăng nhập *
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu SV hoặc mật khẩu phòng thi"
                className="w-full pl-10 pr-10 py-2.5 rounded-lg border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-sm transition cursor-pointer"
          >
            {loading ? "Đang xác thực..." : "Đăng nhập vào phòng thi"}
          </button>
        </form>
      </div>
    </div>
  );
}
