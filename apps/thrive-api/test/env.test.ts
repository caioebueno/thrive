import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/env.js";

const required = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "x".repeat(32),
  TOKEN_ENC_KEY: "a".repeat(64),
  APP_URL: "http://localhost:3001",
  WEB_URL: "http://localhost:3000",
};

describe("loadEnv", () => {
  it("boots without third-party keys", () => {
    const e = loadEnv({ ...required, ANTHROPIC_API_KEY: "" });
    expect(e.META_APP_ID).toBeUndefined();
    expect(e.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("rejects a missing required variable", () => {
    const { DATABASE_URL: _omit, ...rest } = required;
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });
});
