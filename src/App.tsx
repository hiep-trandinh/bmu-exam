import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { apiRequest } from "./api/client";
import type { AdminUserDto } from "./shared/types";
import { AdminLayout, type AdminTab } from "./features/admin/AdminLayout";
import { AdminLoginPage } from "./features/admin/AdminLoginPage";
import { StudentsPage } from "./features/admin/StudentsPage";
import { ExamsPage } from "./features/admin/ExamsPage";
import { PlansPage } from "./features/admin/PlansPage";
import { MonitorPage } from "./features/admin/MonitorPage";
import { ResultsPage } from "./features/admin/ResultsPage";
import { AccountsPage } from "./features/admin/AccountsPage";
import { AuditLogsPage } from "./features/admin/AuditLogsPage";
import { TestCleanupPage } from "./features/admin/TestCleanupPage";
import { StudentPortal } from "./features/student/StudentPortal";

function AdminPortal() {
  const [user, setUser] = useState<AdminUserDto | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>("students");

  useEffect(() => {
    apiRequest<{ user: AdminUserDto }>("/api/auth/me")
      .then((res) => {
        setUser(res.user);
        if (res.user.role === "proctor") {
          setActiveTab("monitor");
        }
      })
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  async function handleLogout() {
    await apiRequest("/api/auth/logout", {
      method: "POST",
      body: JSON.stringify({ scope: "admin" }),
    }).catch(() => undefined);
    setUser(null);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Đang kiểm tra phiên đăng nhập...
      </div>
    );
  }

  if (!user) {
    return (
      <AdminLoginPage
        onSuccess={(loggedUser) => {
          setUser(loggedUser);
          setActiveTab(loggedUser.role === "proctor" ? "monitor" : "students");
        }}
      />
    );
  }

  return (
    <AdminLayout
      user={user}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onLogout={() => void handleLogout()}
    >
      {activeTab === "students" && <StudentsPage />}
      {activeTab === "exams" && <ExamsPage />}
      {activeTab === "plans" && <PlansPage />}
      {activeTab === "monitor" && <MonitorPage currentUser={user} />}
      {activeTab === "results" && <ResultsPage />}
      {activeTab === "accounts" && <AccountsPage currentUser={user} />}
      {activeTab === "audit" && <AuditLogsPage />}
      {activeTab === "cleanup" && <TestCleanupPage />}
    </AdminLayout>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/admin/*" element={<AdminPortal />} />
        <Route path="/thi/*" element={<StudentPortal />} />
        <Route path="/" element={<Navigate to="/thi" replace />} />
        <Route path="*" element={<Navigate to="/thi" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
