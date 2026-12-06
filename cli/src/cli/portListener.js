// Port-listener lookup and refusal wording for the launcher's port cleanup.
// Pure helpers: the caller injects `exec` (child_process.execSync) so tests can
// pass a fake and never touch a real process.

function listeningPid(port, platform, exec) {
  if (platform === "win32") {
    try {
      const output = exec(`netstat -ano | findstr :${port}`, {
        encoding: "utf8",
        shell: true,
        windowsHide: true,
        timeout: 5000
      }).trim();
      const listener = output.split("\n").find(line => line.includes("LISTENING"));
      if (!listener) return null;
      return Number(listener.trim().split(/\s+/).pop());
    } catch {
      return null;
    }
  }
  try {
    // -sTCP:LISTEN: the occupant is a listener. A client that merely has an
    // established connection to this port (a supervisor's health probe, for
    // instance) is not one — and `lsof -ti:${port}` used to hand us its pid.
    const pidOutput = exec(`lsof -ti tcp:${port} -sTCP:LISTEN`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"]
    }).trim();
    if (!pidOutput) return null;
    return Number(pidOutput.split("\n")[0]);
  } catch {
    return null;
  }
}

function portListenerRefusal(port, pid, reason) {
  const who = Number.isInteger(pid) && pid > 1 ? `pid ${pid}` : "an unidentified process";
  if (reason === "foreign") {
    return `Port ${port} is held by ${who}, which is not a DurinDoor process from this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
  }
  if (reason === "changed") {
    return `Port ${port} is held by ${who}, and that process changed identity before DurinDoor could stop it. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
  }
  return `Port ${port} is held by ${who}, and DurinDoor could not verify that the listener belongs to this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
}

module.exports = {
  listeningPid,
  portListenerRefusal,
};
