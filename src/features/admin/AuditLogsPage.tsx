import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import { AUDIT_ACTION_LABELS, getAuditActionLabel } from "../../shared/audit-labels";
import type { AuditLogRowDto } from "../../shared/types";

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRowDto[]>([]);
  const [actionFilter, setActionFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "150" });
      if (actionFilter) params.set("action", actionFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await apiRequest<{ logs: AuditLogRowDto[] }>(
        `/api/admin/monitor/audit-logs?${params.toString()}`
      );
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Không tải được nhật ký hệ thống.");
    } finally {
      setLoading(false);
    }
  }, [actionFilter, search]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Nhật ký Hệ thống (Audit Logs)</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Truy vết bất biến mọi thao tác quản trị, xử lý sự cố thi, gia hạn và xóa bài thi thử nghiệm.
          </p>
        </div>

        <button
          onClick={() => void loadLogs()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium hover:bg-slate-50 cursor-pointer self-start"
        >
          <RefreshCw className="w-4 h-4" />
          Làm mới
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo cán bộ thực hiện, lý do..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">Tất cả loại thao tác</option>
            {Object.entries(AUDIT_ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Thời điểm</th>
                <th className="px-4 py-3">Cán bộ thực hiện</th>
                <th className="px-4 py-3">Thao tác</th>
                <th className="px-4 py-3">Đối tượng</th>
                <th className="px-4 py-3">Lý do / Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Đang tải nhật ký...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Chưa có bản ghi nhật ký phù hợp.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString("vi-VN")}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{log.actorName}</div>
                      <div className="text-slate-400">
                        {log.actorUsername ?? ""} • {log.actorRole}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                        {getAuditActionLabel(log.action)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {log.targetType}
                      {log.targetId ? `:${log.targetId.slice(0, 8)}` : ""}
                    </td>
                    <td className="px-4 py-3 text-slate-700 max-w-md break-words">
                      {log.reason && <div className="font-medium text-slate-900 mb-0.5">{log.reason}</div>}
                      {log.metadata && (
                        <div className="font-mono text-[11px] text-slate-500">
                          {JSON.stringify(log.metadata)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
