/**
 * Regression guard for the endpoint dashboard page.
 *
 * Two bugs were introduced by durindoor commit 2ff1c49b7 in
 * src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.jsx:
 *
 *   1. The `const [editKeyPolicy, setEditKeyPolicy] = useState(...)` declaration
 *      was clobbered by the new external-tunnel state, while the Edit modal
 *      (`draft={editKeyPolicy}`) and the edit/save handlers
 *      (`setEditKeyPolicy(...)`, `apiKeyPolicyPatchFromDraft(editKeyPolicy, ...)`)
 *      still reference both identifiers. Opening the Edit-API-Key modal threw
 *      `ReferenceError: editKeyPolicy is not defined`.
 *   2. The Tailscale reachability updates passed a nonexistent
 *      `setTunnelEverReachableRef` (and, on the other path, the *tunnel* setter)
 *      instead of the Tailscale pair `tsEverReachableRef, setTsEverReachable`.
 *      The status-poll effect threw `setTunnelEverReachableRef is not a function`
 *      once a Tailscale reachable-transition fired.
 *
 * These paths are not covered by a static default render. The guard checks
 * the bindings directly; completed probes now update reachability without
 * passing through the status-poll path.
 *
 * The tunnel writes later moved onto the shared JSON client (durindoor commits
 * 5a7be40ea and 704313b95). The guard below pins that client contract rather
 * than the old raw-`fetch` spelling: every JSON tunnel write goes through
 * `postTunnelAction`, which sends a bodyless, header-free POST and keeps a
 * refusal's parsed body for the caller's own status branch. The raw fetches
 * that remain are the ones the JSON client cannot express: the event-stream
 * install and the cross-origin probes that read no body.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { get, post } from "../../src/shared/utils/api.js";

const ENDPOINT_SRC = readFileSync(
  fileURLToPath(
    new URL(
      "../../src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.jsx",
      import.meta.url,
    ),
  ),
  "utf8",
);
const KEYS_SRC = readFileSync(
  fileURLToPath(
    new URL(
      "../../src/app/(dashboard)/dashboard/keys/KeysPageClient.jsx",
      import.meta.url,
    ),
  ),
  "utf8",
);

// The JSON write options the page hands to the shared client for a tunnel
// write: no default JSON Content-Type, a strict parse on every status, and a
// parse that also runs on 204/205.
const TUNNEL_WRITE_OPTIONS = { defaultHeaders: false, strictJson: true, parseEmptyJson: true };

// Every JSON tunnel write the page owns. The install route is not one of them:
// its response is an event stream read incrementally from res.body.
const TUNNEL_WRITE_ROUTES = [
  "/api/tunnel/enable",
  "/api/tunnel/disable",
  "/api/tunnel/tailscale-enable",
  "/api/tunnel/tailscale-disable",
];

describe("EndpointPageClient regression (2ff1c49b7)", () => {
  it("declares the editKeyPolicy useState binding it references at render/save time", () => {
    // Bug #1: the declaration was accidentally removed.
    expect(KEYS_SRC).toMatch(
      /const\s+\[\s*editKeyPolicy\s*,\s*setEditKeyPolicy\s*\]\s*=\s*useState\(/,
    );
    // Sanity: the identifiers are actually used (guards against a dead declaration).
    expect(KEYS_SRC).toMatch(/draft=\{editKeyPolicy\}/);
    expect(KEYS_SRC).toMatch(/setEditKeyPolicy\(/);
  });

  it("binds each completed probe to its own reachability state", () => {
    expect(ENDPOINT_SRC).toContain("recordProbeResult(ok, tunnelMissRef, setTunnelReachable, tunnelEverReachableRef, setTunnelEverReachable)");
    expect(ENDPOINT_SRC).toContain("recordProbeResult(ok, tsMissRef, setTsReachable, tsEverReachableRef, setTsEverReachable)");
    expect(ENDPOINT_SRC.match(/recordProbeResult\(ok,/g)).toHaveLength(2);
    expect(ENDPOINT_SRC).not.toMatch(/setTunnelEverReachableRef/);
  });

  it("uses the shared JSON client for only the three background status reads", () => {
    expect(ENDPOINT_SRC.match(/get\("\/api\/tunnel\/status"/g)).toHaveLength(3);
    expect(ENDPOINT_SRC.match(/get\("\/api\/tunnel\/status",\s*\{\s*skipErrorBody:\s*true\s*\}\)/g)).toHaveLength(2);
    expect(ENDPOINT_SRC).toMatch(/get\("\/api\/tunnel\/status",\s*\{\s*cache:\s*"no-store",\s*skipErrorBody:\s*true\s*\}\)/);
    expect(ENDPOINT_SRC).toMatch(/requestJSON\("\/api\/tunnel\/status",\s*\{\s*cache:\s*"no-store"\s*\}\)/);
    expect(ENDPOINT_SRC).toMatch(/Promise\.all\(\[[\s\S]*?requestJSON\("\/api\/tunnel\/status"/);
    expect(ENDPOINT_SRC).toMatch(/clientPingUrl\(/);
    expect(ENDPOINT_SRC).toMatch(/clientPingAny\(/);
    expect(ENDPOINT_SRC).toMatch(/catch\s*\{\s*\/\* ignore poll errors \*\/\s*\}/);
  });

  it("routes every tunnel write through the shared JSON client", () => {
    // Each JSON write goes through the shared-client helper, never a raw fetch.
    for (const route of TUNNEL_WRITE_ROUTES) {
      expect(ENDPOINT_SRC).toContain(`postTunnelAction("${route}")`);
    }
    expect(ENDPOINT_SRC).not.toMatch(
      /fetch\(\s*"\/api\/tunnel\/(?:enable|disable|tailscale-enable|tailscale-disable)"/,
    );
    // The helper sends the shared client's bodyless, header-free, strict-parse write.
    expect(ENDPOINT_SRC).toContain(
      "const TUNNEL_WRITE_OPTIONS = { defaultHeaders: false, strictJson: true, parseEmptyJson: true };",
    );
    expect(ENDPOINT_SRC).toMatch(/post\(url,\s*undefined,\s*TUNNEL_WRITE_OPTIONS\)/);
    // A refusal keeps its parsed body so each caller keeps its own status
    // branch and label; a network, abort or parse failure carries no body and
    // keeps throwing.
    expect(ENDPOINT_SRC).toMatch(/Object\.hasOwn\(error,\s*"body"\)/);
    expect(ENDPOINT_SRC).toMatch(/return\s*\{\s*ok:\s*false,\s*data:\s*error\.body\s*\}/);
    // The install route stays a raw fetch: the JSON client cannot read an
    // event stream incrementally from res.body.
    expect(ENDPOINT_SRC).toMatch(/fetch\("\/api\/tunnel\/tailscale-install"/);
  });

  it("keeps background-read failures swallowed and preserves the shared client's null JSON fallback", async () => {
    const originalFetch = globalThis.fetch;
    const options = { skipErrorBody: true };
    try {
      globalThis.fetch = async () => Response.json({ tunnel: { enabled: true } });
      await expect(get("/api/tunnel/status", options)).resolves.toEqual({ tunnel: { enabled: true } });

      globalThis.fetch = async () => new Response("not json", { status: 200 });
      await expect(get("/api/tunnel/status", options)).resolves.toBeNull();

      globalThis.fetch = async () => new Response("unavailable", { status: 503 });
      await expect(get("/api/tunnel/status", options)).rejects.toMatchObject({ status: 503 });

      globalThis.fetch = async () => { throw new TypeError("offline"); };
      await expect(get("/api/tunnel/status", options)).rejects.toThrow("offline");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("sends tunnel writes bodyless and keeps a refusal's parsed body", async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    /** Resolve a rejection so the error's own properties can be inspected. */
    const failure = async (promise) => promise.then(() => null, (error) => error);
    try {
      globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return Response.json({ tunnelUrl: "https://tunnel.example" });
      };
      await expect(post("/api/tunnel/enable", undefined, TUNNEL_WRITE_OPTIONS)).resolves.toEqual({
        tunnelUrl: "https://tunnel.example",
      });

      // The wire shape is a POST with no request body and no default JSON headers.
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe("/api/tunnel/enable");
      expect(calls[0].init.method).toBe("POST");
      expect(calls[0].init.body).toBeUndefined();
      expect(new Headers(calls[0].init.headers).has("Content-Type")).toBe(false);

      // A refusal rejects with its status and its parsed body, so the page can
      // read the server's message instead of losing it.
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ error: "tunnel refused" }), {
          status: 503,
          statusText: "Service Unavailable",
        });
      const refused = await failure(post("/api/tunnel/enable", undefined, TUNNEL_WRITE_OPTIONS));
      expect(refused).toMatchObject({ status: 503, message: "tunnel refused" });
      expect(refused.body).toEqual({ error: "tunnel refused" });
      expect(Object.hasOwn(refused, "body")).toBe(true);

      // A body that does not parse fails the write: it carries no body, so the
      // page keeps throwing instead of branching on a missing message.
      globalThis.fetch = async () => new Response("not json", { status: 500 });
      const unreadable = await failure(post("/api/tunnel/enable", undefined, TUNNEL_WRITE_OPTIONS));
      expect(unreadable).toBeInstanceOf(SyntaxError);
      expect(Object.hasOwn(unreadable, "body")).toBe(false);

      // A network failure is not a refusal either: it carries no body and throws.
      globalThis.fetch = async () => { throw new TypeError("offline"); };
      const offline = await failure(post("/api/tunnel/enable", undefined, TUNNEL_WRITE_OPTIONS));
      expect(offline).toBeInstanceOf(TypeError);
      expect(offline.message).toBe("offline");
      expect(Object.hasOwn(offline, "body")).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
