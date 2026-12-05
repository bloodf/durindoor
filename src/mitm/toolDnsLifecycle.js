/**
 * Bare Node CommonJS boundary for per-tool DNS toggles and standalone Root CA
 * trust. Requires nothing: every capability is injected and invoked at call time.
 *
 * State ownership: this factory holds no state. The owner keeps the start gate,
 * root-CA lock, cached sudo password, settings hooks and desired DNS state.
 * Construction calls no port.
 *
 * Tool ID/host validation belongs to addDNSEntry/removeDNSEntry. Both run before
 * the desired state is written, so a refused tool leaves that state untouched.
 *
 * @param {object} ports
 * @param {{runAfterIdle: Function}} ports.startGate The owner's lifecycle gate,
 *   shared with start/stop. Called as a method.
 * @param {() => Promise<{running: boolean}>} ports.getMitmStatus
 * @param {(provided?: string) => Promise<string|null>} ports.getInMemoryPassword
 * @param {(tool: string, password: string|null) => Promise<void>} ports.addDNSEntry
 * @param {(tool: string, password: string|null) => Promise<void>} ports.removeDNSEntry
 * @param {(tool: string, enabled: boolean) => Promise<void>} ports.saveDnsToolState
 * @param {(operation: Function) => Promise<*>} ports.withRootCALock
 * @param {{existsSync: Function}} ports.fs
 * @param {{join: Function}} ports.path
 * @param {string} ports.MITM_DIR Directory holding rootCA.crt.
 * @param {boolean} ports.IS_WIN Fixed for the life of the owner.
 * @param {boolean} ports.IS_MAC Fixed for the life of the owner.
 * @param {() => boolean} ports.isSudoAvailable
 * @param {() => boolean} ports.isSudoPasswordRequired
 * @param {(password: string|null, certPath: string) => Promise<void>} ports.installCert
 * @param {(certPath: string) => Promise<boolean>} ports.checkCertInstalled
 * @param {(password: string) => void} ports.setCachedPassword
 * @param {(message: string) => void} ports.log
 * @returns {{enableToolDNS: Function, disableToolDNS: Function, trustCert: Function}}
 */
function createToolDnsLifecycle({
  startGate, getMitmStatus, getInMemoryPassword, addDNSEntry, removeDNSEntry, saveDnsToolState,
  withRootCALock, fs, path, MITM_DIR, IS_WIN, IS_MAC, isSudoAvailable, isSudoPasswordRequired,
  installCert, checkCertInstalled, setCachedPassword, log,
}) {
  /**
   * Enable DNS for a specific tool (requires server running)
   */
  async function enableToolDNS(tool, sudoPassword) {
    return startGate.runAfterIdle(async () => {
      const status = await getMitmStatus();
      if (!status.running) throw new Error("MITM server is not running. Start the server first.");
      const password = await getInMemoryPassword(sudoPassword);
      await addDNSEntry(tool, password);
      try {
        await saveDnsToolState(tool, true);
      } catch (error) {
        try {await removeDNSEntry(tool, password);} catch (rollbackError) {error.rollbackError = rollbackError;}
        throw error;
      }
      return { success: true };
    });
  }

  /**
   * Disable DNS for a specific tool
   */
  async function disableToolDNS(tool, sudoPassword) {
    return startGate.runAfterIdle(async () => {
      const password = await getInMemoryPassword(sudoPassword);
      await removeDNSEntry(tool, password);
      try {
        await saveDnsToolState(tool, false);
      } catch (error) {
        try {await addDNSEntry(tool, password);} catch (rollbackError) {error.rollbackError = rollbackError;}
        throw error;
      }
      return { success: true };
    });
  }

  /**
   * Install Root CA to system trust store (standalone, no server start)
   */
  async function trustCert(sudoPassword) {
    return startGate.runAfterIdle(() => withRootCALock(async () => {
      const rootCACertPath = path.join(MITM_DIR, "rootCA.crt");
      if (!fs.existsSync(rootCACertPath)) throw new Error("Root CA not found. Start server first to generate it.");
      const password = await getInMemoryPassword(sudoPassword);
      if (!IS_WIN && !IS_MAC && !isSudoAvailable()) {
        await installCert(null, rootCACertPath);
        if (!(await checkCertInstalled(rootCACertPath))) {
          log(`🔐 Cert: system trust unavailable and no verifiable NSS database exists. Use file: ${rootCACertPath}`);
        }
        return;
      }
      if (!password && isSudoPasswordRequired()) throw new Error("Sudo password required to trust certificate");
      await installCert(password, rootCACertPath);
      if (password) setCachedPassword(password);
    }));
  }

  return { enableToolDNS, disableToolDNS, trustCert };
}

module.exports = { createToolDnsLifecycle };
