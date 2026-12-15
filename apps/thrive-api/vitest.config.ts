import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://thrive:thrive@localhost:5432/thrive_test",
      REDIS_URL: "redis://localhost:6379",
      SESSION_SECRET: "test-session-secret-at-least-32-chars-long",
      TOKEN_ENC_KEY: "0000000000000000000000000000000000000000000000000000000000000000",
      APP_URL: "http://localhost:3001",
      WEB_URL: "http://localhost:3000",
      META_APP_ID: "test",
      META_APP_SECRET: "test",
      META_CONFIG_ID: "test",
      META_GRAPH_VERSION: "v21.0",
      RESEND_API_KEY: "test",
      ANTHROPIC_API_KEY: "test",
    },
  },
});
