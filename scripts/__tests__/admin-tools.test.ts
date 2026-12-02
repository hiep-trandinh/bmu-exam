import { describe, expect, it } from "vitest";
import { parseCliArgs, parseEnvFileContent } from "../lib/admin-tools.ts";

describe("admin-tools", () => {
  it("parses .env key-value pairs stripping quotes and comments", () => {
    const parsed = parseEnvFileContent(`
      # Comment line
      DATABASE_URL="postgresql://user:pass@host/db?sslmode=require"
      JWT_SECRET='super-secret-key-1234567890'
      APP_ENV=production
    `);

    expect(parsed.DATABASE_URL).toBe("postgresql://user:pass@host/db?sslmode=require");
    expect(parsed.JWT_SECRET).toBe("super-secret-key-1234567890");
    expect(parsed.APP_ENV).toBe("production");
  });

  it("parses CLI flags for setup-admin tool", () => {
    const args = parseCliArgs([
      "--username=admin",
      "--password=trandinhhiep",
      "--fullname=Quản trị viên",
      "--reset",
    ]);

    expect(args.username).toBe("admin");
    expect(args.password).toBe("trandinhhiep");
    expect(args.fullname).toBe("Quản trị viên");
    expect(args.reset).toBe(true);
  });
});
