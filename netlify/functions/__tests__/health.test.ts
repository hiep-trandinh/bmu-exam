import { beforeEach, describe, expect, it } from "vitest";
import { runHealthCheck } from "../health";

describe("health endpoint", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-at-least-32-characters-long";
    process.env.DATABASE_URL = "postgresql://test";
    process.env.APP_ENV = "production";
  });

  it("returns 200 healthy when DB and JWT_SECRET are ready", async () => {
    const res = await runHealthCheck({
      checkDb: async () => ({ connected: true, latestMigration: "0001_init.sql" }),
    });
    const body = (await res.json()) as {
      ok: boolean;
      data: { status: string; dbConnected: boolean; latestMigration: string };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe("healthy");
    expect(body.data.dbConnected).toBe(true);
    expect(body.data.latestMigration).toBe("0001_init.sql");
  });

  it("returns 503 unhealthy when DB connection fails", async () => {
    const res = await runHealthCheck({
      checkDb: async () => {
        throw new Error("Connection refused");
      },
    });
    const body = (await res.json()) as { data: { status: string; dbConnected: boolean } };

    expect(res.status).toBe(503);
    expect(body.data.status).toBe("unhealthy");
    expect(body.data.dbConnected).toBe(false);
  });
});
