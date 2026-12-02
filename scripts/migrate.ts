import { loadLocalEnvFiles, runMigrations } from "./lib/admin-tools.ts";

async function main() {
  loadLocalEnvFiles();
  const databaseUrl = process.env.DATABASE_URL ?? process.env.NETLIFY_DATABASE_URL ?? "";
  await runMigrations(databaseUrl);
}

main().catch((error) => {
  console.error("Lỗi khi chạy migration:", error);
  process.exit(1);
});
