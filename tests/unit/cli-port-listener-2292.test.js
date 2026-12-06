import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { listeningPid, portListenerRefusal } from "../../cli/src/cli/portListener.js";

const cliSource = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");

describe("listeningPid (issue #2292)", () => {
  it("reads the pid from the LISTENING line of win32 netstat output", () => {
    const exec = vi.fn(() => [
      "  TCP    0.0.0.0:20128    0.0.0.0:0    LISTENING    4321",
      "  TCP    127.0.0.1:20128  127.0.0.1:51000  ESTABLISHED  999",
    ].join("\n"));
    expect(listeningPid(20128, "win32", exec)).toBe(4321);
    expect(exec.mock.calls[0][0]).toBe("netstat -ano | findstr :20128");
  });

  it("returns null on win32 when no line is LISTENING", () => {
    const exec = () => "  TCP    127.0.0.1:20128  127.0.0.1:51000  ESTABLISHED  999";
    expect(listeningPid(20128, "win32", exec)).toBeNull();
  });

  it("returns the first pid from lsof output on other platforms", () => {
    const exec = vi.fn(() => "1234\n5678\n");
    expect(listeningPid(20128, "linux", exec)).toBe(1234);
    expect(exec.mock.calls[0][0]).toBe("lsof -ti tcp:20128 -sTCP:LISTEN");
  });

  it("returns null when lsof prints nothing", () => {
    expect(listeningPid(20128, "darwin", () => "\n")).toBeNull();
  });

  it("returns null when exec throws, on win32 and elsewhere", () => {
    const throwing = () => { throw new Error("command failed"); };
    expect(listeningPid(20128, "win32", throwing)).toBeNull();
    expect(listeningPid(20128, "linux", throwing)).toBeNull();
  });
});

describe("portListenerRefusal (issue #2292)", () => {
  it("names a foreign listener by pid", () => {
    expect(portListenerRefusal(20128, 4321, "foreign")).toBe(
      "Port 20128 is held by pid 4321, which is not a DurinDoor process from this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.",
    );
  });

  it("names a listener that changed identity before it could be stopped", () => {
    expect(portListenerRefusal(20128, 4321, "changed")).toBe(
      "Port 20128 is held by pid 4321, and that process changed identity before DurinDoor could stop it. DurinDoor will not stop it. Choose another port or stop the listener yourself.",
    );
  });

  it("uses the unverifiable wording for unknown reasons", () => {
    expect(portListenerRefusal(20128, 4321, "unknown")).toBe(
      "Port 20128 is held by pid 4321, and DurinDoor could not verify that the listener belongs to this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.",
    );
  });

  it("says 'an unidentified process' for pid <= 1 or a non-integer pid", () => {
    for (const pid of [1, 0, -5, null, undefined, "4321"]) {
      const message = portListenerRefusal(20128, pid, "foreign");
      expect(message).toContain("is held by an unidentified process,");
      expect(message).not.toContain("pid ");
    }
  });
});

describe("cli.js wiring (issue #2292)", () => {
  it("requires the port-listener module and no longer defines the helpers inline", () => {
    expect(cliSource).toContain('require("./src/cli/portListener")');
    expect(cliSource).not.toMatch(/^function listeningPid\(/m);
    expect(cliSource).not.toMatch(/^function portListenerRefusal\(/m);
  });
});
