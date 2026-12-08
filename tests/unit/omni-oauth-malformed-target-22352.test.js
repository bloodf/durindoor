import http from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { startLocalServer, startCodexProxy, stopCodexProxy, startXaiProxy, stopXaiProxy } from "@/lib/oauth/utils/server.js";

afterEach(() => vi.restoreAllMocks());
it.each(["local", "codex", "xai"])("rejects malformed %s callback URLs without stopping the listener", async (kind) => {
  const create = http.createServer;
  const listen = http.Server.prototype.listen;
  let handler;
  let server;
  vi.spyOn(http, "createServer").mockImplementation((callback) => {
    handler = callback;
    server = create(callback);
    return server;
  });
  vi.spyOn(http.Server.prototype, "listen").mockImplementation(function (_port, host, callback) {
    return listen.call(this, 0, host, callback);
  });
  const callback = vi.fn();
  let local;
  try {
    if (kind === "local") local = await startLocalServer(callback);
    else if (kind === "codex") await startCodexProxy(3000);
    else await startXaiProxy(3000);
    const response = { writeHead: vi.fn(), end: vi.fn() };
    // Call the real listener at its HTTP boundary, without an uncaught event throw.
    await handler({ url: "http://[", headers: {} }, response);
    expect(response.writeHead).toHaveBeenCalledWith(400, { "Content-Type": "text/plain; charset=utf-8" });
    expect(response.end).toHaveBeenCalledWith("Bad request");
    expect(callback).not.toHaveBeenCalled();
    expect(server.listening).toBe(true);
    const status = await new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: server.address().port, path: "/not-a-callback" }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      }).on("error", reject);
    });
    expect(status).toBe(404);
  } finally {
    if (local) await new Promise(resolve => local.server.close(resolve));
    if (kind === "codex") await stopCodexProxy();
    if (kind === "xai") await stopXaiProxy();
  }
});
