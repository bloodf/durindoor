import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");

describe("instrumentation process title ownership (#2292)", () => {
  it("does not set process.title from src/instrumentation.node.js", () => {
    const source = fs.readFileSync(path.join(root, "src/instrumentation.node.js"), "utf8");
    expect(source).not.toMatch(/process\.title/);
  });

  it("keeps setProcessTitle exported from custom-server.js as the sole owner", () => {
    const source = fs.readFileSync(path.join(root, "custom-server.js"), "utf8");
    expect(source).toMatch(/function setProcessTitle\(/);
    expect(source).toMatch(/module\.exports\s*=\s*\{[\s\S]*\bsetProcessTitle\b[\s\S]*\}/);
  });
});
