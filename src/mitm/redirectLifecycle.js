/**
 * MITM port-redirect lifecycle: journaled install/remove orchestration.
 *
 * Module boundary: bare-Node CommonJS (`require`/`module.exports`), loadable
 * without a bundler or ESM loader. This module is the extracted orchestration
 * of the former manager.js routines `mutatePortRedirect`,
 * `installPortRedirect` and `removePortRedirect`; their bodies are moved here
 * unchanged in ordering, journaling, ownership checks, quarantine, rollback
 * and error codes. It never imports `./manager` (no circular import), never
 * builds shell text itself (`./portRedirect` stays the low-level builder),
 * and performs no privileged work except through the injected effect ports.
 *
 * State ownership: this module holds NO mutable state. The redirect ownership
 * state is the journal file owned by the `./redirectJournal` store, reached
 * only through the journal ports below. Manager runtime flags such as
 * `serverRedirectOwned` stay in manager.js and are untouched by these
 * routines (callers update them around the calls, exactly as before).
 *
 * Factory dependency contract for `createRedirectLifecycle(ports)`.
 * Every port is read when an operation runs, never cached at factory time, so
 * the caller may pass an object with getters, replace properties later, or
 * pass `() => value` thunks for scalar ports; manager mocks and require-cache
 * reloads therefore stay live. A missing required port throws a TypeError at
 * the first operation that needs it (fail closed, never a silent no-op).
 *
 * Platform / scalar ports (value or `() => value`; required):
 * - `isWindows`     manager `IS_WIN` (selects the elevated PowerShell path).
 * - `isMac`         manager `IS_MAC` (selects pf over iptables).
 * - `publicPort`    manager `MITM_PORT` (443).
 * - `internalPort`  manager `MITM_NODE_PORT` (POSIX unprivileged listener).
 *
 * Effect ports (functions):
 * - `isSudoAvailable()` (required) manager import from `./dns/dnsConfig`.
 * - `execWithPassword(command, password, options)` POSIX sudo executor.
 *                   Default: resolved lazily from `./dns/dnsConfig` at call
 *                   time, as the manager body did.
 * - `runElevatedPowerShell(script)` Windows elevated executor. Default:
 *                   resolved lazily from `./winElevated.js` at call time.
 * - `requireNumericUid()`, `requireWindowsSid()`, `buildLinuxRedirect(opts)`,
 *   `buildMacRedirect(opts)`, `buildWindowsRedirect(opts)`.
 *                   Default lazily: `./portRedirect` (pure builders/identity).
 *
 * Journal ports (required; the `./redirectJournal` store operations):
 * - `readRedirectJournal()`, `assertRedirectJournalOwner(record)`,
 *   `createRedirectJournal()`, `replaceRedirectJournalIfMatches(expected, next)`,
 *   `removeRedirectJournalSnapshot(snapshot, record)`.
 *
 * Returned operations (names and signatures match the former manager.js
 * functions): `mutatePortRedirect(action, sudoPassword, { allowExisting })`,
 * `installPortRedirect(sudoPassword)`, `removePortRedirect(sudoPassword)`.
 *
 * Mechanical manager wiring (dependent unit):
 *   const { mutatePortRedirect, installPortRedirect, removePortRedirect } =
 *     createRedirectLifecycle({
 *       isWindows: () => IS_WIN, isMac: () => IS_MAC,
 *       publicPort: MITM_PORT, internalPort: MITM_NODE_PORT,
 *       isSudoAvailable: () => isSudoAvailable(),
 *       requireNumericUid: () => requireNumericUid(),
 *       requireWindowsSid: () => requireWindowsSid(),
 *       buildLinuxRedirect: (o) => buildLinuxRedirect(o),
 *       buildMacRedirect: (o) => buildMacRedirect(o),
 *       buildWindowsRedirect: (o) => buildWindowsRedirect(o),
 *       readRedirectJournal: () => readRedirectJournal(),
 *       assertRedirectJournalOwner: (r) => assertRedirectJournalOwner(r),
 *       createRedirectJournal: () => createRedirectJournal(),
 *       replaceRedirectJournalIfMatches: (a, b) => replaceRedirectJournalIfMatches(a, b),
 *       removeRedirectJournalSnapshot: (s, r) => removeRedirectJournalSnapshot(s, r)
 *     });
 *   (execWithPassword / runElevatedPowerShell keep their lazy call-time
 *   resolution by default.)
 */
"use strict";

const { isFunction } = require("../shared/utils/typeChecks.cjs");

const UNCERTAIN_CODE = "MITM_PRIVILEGED_OPERATION_UNCERTAIN";
const TERMINATION_UNCONFIRMED_CODE = "PRIVILEGED_TERMINATION_UNCONFIRMED";

function resolveValue(value) {
  return isFunction(value) ? value() : value;
}

function createRedirectLifecycle(ports = {}) {
  const opts = ports || {};

  const scalar = (name) => {
    const value = resolveValue(opts[name]);
    if (value === undefined) throw new TypeError(`createRedirectLifecycle requires ${name}`);
    return value;
  };
  const port = (name, moduleId) => {
    const fn = opts[name];
    if (isFunction(fn)) return fn;
    if (!moduleId) throw new TypeError(`createRedirectLifecycle requires ${name} port`);
    const resolved = require(moduleId)[name];
    if (!isFunction(resolved)) throw new TypeError(`createRedirectLifecycle could not resolve ${name}`);
    return resolved;
  };
  const isWindows = () => Boolean(scalar("isWindows"));
  const isMac = () => Boolean(scalar("isMac"));
  const journalPort = (name) => port(name);

  async function mutatePortRedirect(action, sudoPassword, { allowExisting = true } = {}) {
    if (isWindows()) {
      const runElevatedPowerShell = port("runElevatedPowerShell", "./winElevated.js");
      const sid = port("requireWindowsSid", "./portRedirect")();
      await runElevatedPowerShell(port("buildWindowsRedirect", "./portRedirect")({ sid, publicPort: scalar("publicPort"), allowExisting })[action]);
      return;
    }
    if (!port("isSudoAvailable")()) {
      if (action === "remove") return;
      throw new Error("sudo is required to redirect local port 443 to the unprivileged MITM server");
    }
    const execWithPassword = port("execWithPassword", "./dns/dnsConfig");
    const uid = port("requireNumericUid", "./portRedirect")();
    const redirect = isMac() ?
    port("buildMacRedirect", "./portRedirect")({ uid, publicPort: scalar("publicPort"), internalPort: scalar("internalPort"), allowExisting }) :
    port("buildLinuxRedirect", "./portRedirect")({ uid, publicPort: scalar("publicPort"), internalPort: scalar("internalPort"), allowExisting });
    // The diagnostic operation tag is ignored by the production executor but
    // lets platform-neutral tests inject install and rollback outcomes without
    // guessing from shell text that legitimately contains its own cleanup trap.
    await execWithPassword(redirect[action], sudoPassword || "", {
      operation: action,
      scope: "mitm-port-redirect"
    });
  }

  async function installPortRedirect(sudoPassword) {
    const readRedirectJournal = journalPort("readRedirectJournal");
    const assertRedirectJournalOwner = journalPort("assertRedirectJournalOwner");
    const createRedirectJournal = journalPort("createRedirectJournal");
    const replaceRedirectJournalIfMatches = journalPort("replaceRedirectJournalIfMatches");
    const removeRedirectJournalSnapshot = journalPort("removeRedirectJournalSnapshot");
    let journal;
    let hadJournal = false;
    let createdJournal = false;
    let mutationDispatched = false;
    try {
      try {
        ({ record: journal } = readRedirectJournal());
        if (!journal) throw new Error("Malformed MITM redirect ownership journal");
        assertRedirectJournalOwner(journal);
        if (journal.state === "installing" || journal.state === "uncertain") {
          if (journal.state === "installing") {
            const quarantined = { ...journal, state: "uncertain" };
            if (!replaceRedirectJournalIfMatches(journal, quarantined)) {
              const changed = new Error("A stale installing journal changed before it could be quarantined");
              changed.code = UNCERTAIN_CODE;
              throw changed;
            }
            journal = quarantined;
          }
          const uncertain = new Error("A previous privileged MITM operation has an unconfirmed outcome; reboot and perform the documented manual recovery before retrying");
          uncertain.code = UNCERTAIN_CODE;
          throw uncertain;
        }
        hadJournal = true;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        journal = createRedirectJournal();
        createdJournal = true;
      }

      mutationDispatched = true;
      await mutatePortRedirect("install", sudoPassword, { allowExisting: hadJournal });
      if (journal.state === "installing") {
        const installed = { ...journal, state: "installed" };
        if (!replaceRedirectJournalIfMatches(journal, installed)) {
          throw new Error("MITM redirect journal changed before installation commit");
        }
        journal = installed;
      }
    } catch (error) {
      if (error.code === UNCERTAIN_CODE) throw error;
      if (error.code === TERMINATION_UNCONFIRMED_CODE) {
        // The wrapper could have returned while a privileged descendant was
        // still running. Persist an irreversible quarantine marker: neither a
        // start nor a stop may race that process with an inverse mutation.
        const uncertainJournal = { ...journal, state: "uncertain" };
        let quarantineError = null;
        if (!journal || !replaceRedirectJournalIfMatches(journal, uncertainJournal)) {
          quarantineError = new Error("MITM redirect journal could not be quarantined after an unconfirmed privileged operation");
        }
        const uncertain = new Error("Privileged MITM mutation outcome is unconfirmed; reboot and perform the documented manual recovery before retrying");
        uncertain.code = UNCERTAIN_CODE;
        uncertain.cause = error;
        if (quarantineError) uncertain.cleanupError = quarantineError;
        throw uncertain;
      }
      try {
        // A normal rejection means the privileged process tree has closed. It is
        // now safe to run the exact inverse operation and discard our journal.
        if (mutationDispatched) await mutatePortRedirect("remove", sudoPassword);
        if ((mutationDispatched || createdJournal) && journal) {
          const current = readRedirectJournal();
          if (current.record?.nonce === journal.nonce &&
          !removeRedirectJournalSnapshot(current.snapshot, current.record)) {
            throw new Error("MITM redirect journal changed during failed-install cleanup");
          }
        }
      } catch (cleanupError) {
        error.cleanupError = cleanupError;
        // Preserve the journal as recovery authority when cleanup is incomplete.
        throw error;
      }
      throw error;
    }
  }

  async function removePortRedirect(sudoPassword) {
    const readRedirectJournal = journalPort("readRedirectJournal");
    const assertRedirectJournalOwner = journalPort("assertRedirectJournalOwner");
    const replaceRedirectJournalIfMatches = journalPort("replaceRedirectJournalIfMatches");
    const removeRedirectJournalSnapshot = journalPort("removeRedirectJournalSnapshot");
    let snapshot = null;
    let journal = null;
    try {
      ({ snapshot, record: journal } = readRedirectJournal());
      if (journal) {
        assertRedirectJournalOwner(journal);
        if (journal.state === "installing" || journal.state === "uncertain") {
          if (journal.state === "installing") {
            const quarantined = { ...journal, state: "uncertain" };
            if (!replaceRedirectJournalIfMatches(journal, quarantined)) {
              const changed = new Error("A stale installing journal changed before it could be quarantined");
              changed.code = UNCERTAIN_CODE;
              throw changed;
            }
            journal = quarantined;
          }
          const uncertain = new Error("Refusing cleanup while a previous privileged MITM operation has an unconfirmed outcome; reboot and perform the documented manual recovery");
          uncertain.code = UNCERTAIN_CODE;
          throw uncertain;
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    await mutatePortRedirect("remove", sudoPassword);
    if (snapshot && !removeRedirectJournalSnapshot(snapshot, journal)) {
      throw new Error("MITM redirect journal changed during cleanup");
    }
  }

  return { mutatePortRedirect, installPortRedirect, removePortRedirect };
}

module.exports = { createRedirectLifecycle };
