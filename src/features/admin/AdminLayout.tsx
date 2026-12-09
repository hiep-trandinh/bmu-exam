import type { ReactNode } from "react";
import {
  Users,
  FileText,
  CalendarClock,
  Activity,
  BarChart3,
  Trash2,
  ScrollText,
  UserCog,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import type { AdminUserDto } from "../../shared/types";

export type AdminTab =
  | "students"
  | "exams"
  | "plans"
  | "monitor"
  | "results"
  | "accounts"
  | "audit"
  | "cleanup";

interface AdminLayoutProps {
  user: AdminUserDto;
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  onLogout: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: typeof Users;
  roles: Array<"admin" | "proctor">;
}> = [
    { id: "students", label: "Quản lý Sinh viên", icon: Users, roles: ["admin"] },
    { id: "exams", label: "Đề thi & Câu hỏi", icon: FileText, roles: ["admin"] },
    { id: "plans", label: "Kế hoạch thi", icon: CalendarClock, roles: ["admin"] },
    { id: "monitor", label: "Giám sát & Sự cố", icon: Activity, roles: ["admin", "proctor"] },
    { id: "results", label: "Kết quả & Xuất Excel", icon: BarChart3, roles: ["admin", "proctor"] },
    { id: "accounts", label: "Tài khoản Admin & MK", icon: UserCog, roles: ["admin"] },
    { id: "audit", label: "Nhật ký hệ thống", icon: ScrollText, roles: ["admin"] },
    { id: "cleanup", label: "Xóa bài thi Test", icon: Trash2, roles: ["admin"] },
  ];

export function AdminLayout({
  user,
  activeTab,
  onSelectTab,
  onLogout,
  children,
}: AdminLayoutProps) {
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      <aside className="w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0 print:hidden">
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="font-bold text-sm leading-tight">KSNK - BMU</div>
            <div className="text-xs text-slate-400">Quản trị kỳ thi trắc nghiệm</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${active
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-medium truncate">{user.fullName}</div>
            <div className="text-xs text-slate-400 uppercase">{user.role}</div>
          </div>
          <button
            onClick={onLogout}
            title="Đăng xuất"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 md:p-8 max-w-7xl w-full mx-auto">
        {children}
      </main>
    </div>
  );
}
