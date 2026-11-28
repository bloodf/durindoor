import { describe, expect, it, vi } from "vitest";
import registerOAuth from "../../website/src/mock/handlers/providers/oauth.js";
import { createRouter } from "../../website/src/mock/router.js";

describe("cursor website demo login", () => {
  it("completes Cursor demo sessions once and respects cancel and expiry", () => {
    const router = createRouter();
    let rows = [];
    let nextId = 0;
    const demoStore = {
      list: () => rows,
      newId: () => `cursor-demo-${++nextId}`,
      insert: (_collection, row) => { rows = [...rows, row]; },
    };
    registerOAuth(router, { store: demoStore });
    const call = (action, body = {}) => {
      const hit = router.match("POST", `/api/oauth/cursor/login/${action}`);
      expect(hit).not.toBeNull();
      return hit.route.handler({ params: hit.params, body, url: new URL("https://demo.invalid/dashboard") });
    };
    const first = call("start");
    expect(new URL(first.loginUrl).origin).toBe("https://demo.invalid");
    expect(first.expiresInSeconds).toBe(60);
    const body = { sessionId: first.sessionId };
    expect(call("poll", body)).toEqual({ status: "pending" });
    expect(rows).toHaveLength(0);
    const done = call("poll", body);
    expect(done.status).toBe("ok");
    expect(done.success).toBe(true);
    expect(done.connection.provider).toBe("cursor");
    expect(call("poll", body)).toEqual(done);
    expect(rows).toHaveLength(1);
    for (const secret of ["accessToken", "refreshToken", "apiKey", "demoQuota"]) {
      expect(done.connection).not.toHaveProperty(secret);
    }
    const second = call("start");
    expect(second.sessionId).not.toBe(first.sessionId);
    call("poll", { sessionId: second.sessionId });
    const other = call("poll", { sessionId: second.sessionId });
    expect(other.connection.id).not.toBe(done.connection.id);
    expect(rows).toHaveLength(2);
    const cancelled = call("start");
    expect(call("cancel", { sessionId: cancelled.sessionId })).toEqual({ success: true });
    expect(call("poll", { sessionId: cancelled.sessionId }).status).toBe("error");
    expect(call("poll", { sessionId: "missing" }).status).toBe("error");
    const expired = call("start");
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 61000);
    try {
      expect(call("poll", { sessionId: expired.sessionId }).status).toBe("error");
      expect(rows).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });
});
