import { defineConfig } from "vitest/config";
// Second independent audit (remediation commit 0eb5251). FAILING test = confirmed defect.
// Run: npx vitest run --config dev/audit2/vitest.config.ts
export default defineConfig({
  test: { globals: false, environment: "node", include: ["dev/audit2/tests/**/*.test.ts"], testTimeout: 120000 },
});
