# 5423 owned Headroom lifecycle

Source PR [decolua/9router#5423](https://github.com/decolua/9router/pull/5423). Frozen head `f101d10fedd7ea7224a8fe3698cced9a3c9a89ce`. Frozen base `1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d`. The immutable comparison is 11 files. This port covers symlink identity and the caller-requested port lifecycle. It does not copy process adoption or the proxy HTML hunks.

## Implemented

- `resolveHeadroomExecutable` and `findPython310` resolve a symlinked `headroom` console script and prefer `python3`, `python3.14`, `python3.13`, or `python` beside that real file when the managed venv has no interpreter. The managed venv interpreter still wins when it exists.
- `describeExternalInstall` compares executable identity with `realpath`. A PATH symlink to the managed console script stays the managed install.
- Unix Headroom probe `PATH` includes `/Library/Frameworks/Python.framework/Versions/3.14/bin`, next to the existing 3.13 framework entry.
- `parsePortFromUrl` is shared by start, stop, and restart. Status uses the same rules in the route: an explicit URL port is the requested port, and a URL with no port stays on 8787. Status does not import the detect export, so a detect stand-in that only stubs `getHeadroomStatus` still returns the redacted URL.
- `startHeadroomProxy` records `pid` and port. A later start for a different recorded port throws `PORT_MISMATCH` and does not spawn or signal. A healthy URL with no owned child is still the external reuse result from #5850.
- `stopHeadroomProxy({ port })` signals only the child recorded for that port. A different owned port returns `port_mismatch`. No owned child returns `not_running`. Neither path signals a host listener.
- `GET /api/headroom/status` reports `managedPid` only for the requested port.
- `restartHeadroomProxy` and `POST /api/headroom/restart` stop the owned child and start it on the requested port. A healthy listener DurinDoor does not own throws `FOREIGN_LISTENER` and is not signaled. A non-loopback URL returns the existing `EXTERNAL_PROXY` diagnostic.

## Already present

- Windows Python 3.14 Scripts directories and `C:\Python314` in `detect.js` (`tests/unit/port9r-headroom-python314-paths-5607.test.js`, #5607). Not duplicated.
- `pythonEnv.js` `VERSION_LOOKAHEAD` already probes `python3.14` by command name. Interpreter `realpath` dedupe was already there.
- Managed venv first, PATH second. Venv directory symlink and untrusted-owner refusal stay in `ensureManagedVenv`.
- #5850 external healthy proxy reuse, startup-race reuse, and early-exit failure stay in `startHeadroomProxy`. No `lsof`, `netstat`, `wmic`, or `ps` adoption was added.
- Owned-child stop still uses the `ChildProcess` handle, then the PID file. TERM, KILL, PID-file preservation, and startup `clearPid` are unchanged when `port` is omitted.
- Start, stop, status, and restart keep JSON `SetupError` diagnostics. Status still redacts URL userinfo for a non-operator caller.

## Unresolved

- Proxy HTML and redirect hunks in `src/app/api/headroom/proxy/[...path]/route.js` are outside this edit. Nested dashboard asset and settings rewrites from the 11-file diff are not claimed done. Existing `rewriteHeadroomHtml` / `rewriteLocation` behavior stays whatever that route already does.
- Source HTTP 503 HTML errors are not copied. DurinDoor proxy failures stay sanitized JSON. That contract is not weakened.
- Source `getManagedPid(port)` adopts any command line that looks like `headroom proxy` on that port, including a process this program did not spawn, and stop/restart then signal it. That adoption is rejected. A foreign listener is never signaled, killed, or restarted.
- Source `parsePortFromUrl` returns 80 for `http:` and 443 for `https:` when the URL omits a port. DurinDoor keeps 8787 so `http://localhost` remains the local Headroom default.
- Source telemetry environment variables and `codeAware` / `kompress` settings flags are not part of this ownership change. Launch flags stay `--port` plus `--disable-kompress` unless the caller passes `kompress: true`.
- No dashboard, tunnel, service, or settings edit.

Fixture proof is `tests/unit/headroom-ownership-port-5423.test.js`. It imports the real helpers and routes. Child-process, fetch, and `process.kill` are mocked. Symlinks and the PID file live under a disposable `DATA_DIR`. The suite does not listen, does not use port 11434, and does not signal a real PID.
