/**
 * Bare Node CommonJS trust journal boundary. All capabilities are injected and
 * invoked live; the manager owns the root-CA lock, restart state and generation.
 * Retirement requires verified replacement trust. Publication owns only the inode
 * it exclusively created; uncertain cleanup retains artifacts for recovery.
 */
function createTrustRotation({
  fs, path, platform, MITM_DIR, getInMemoryPassword, uninstallCert,
  fsyncParentDirectory, readFileSnapshot, removeFileIfUnchanged,
}) {
  async function cleanupPendingTrustRotations(sudoPassword, { replacementTrusted = false } = {}) {
    if (!replacementTrusted) {
      throw new Error("Refusing to remove previous Root CA trust before replacement trust is verified");
    }
    if (!fs.existsSync(MITM_DIR)) return;
    const pending = fs.readdirSync(MITM_DIR)
      .filter((name) => /^\.rootCA\.previous\.[a-f0-9.]+\.crt$/.test(name));
    for (const name of pending) {
      const certPath = path.join(MITM_DIR, name);
      const stat = fs.lstatSync(certPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe pending Root CA trust journal: ${certPath}`);
      }
      const snapshot = readFileSnapshot(certPath, fs);
      if (snapshot.identity.dev !== String(stat.dev) || snapshot.identity.ino !== String(stat.ino)) {
        throw new Error("Pending Root CA trust journal changed before retirement");
      }
      const password = await getInMemoryPassword(sudoPassword);
      await uninstallCert(password, certPath);
      if (!removeFileIfUnchanged(certPath, snapshot, fs)) {
        throw new Error("Pending Root CA trust journal changed during retirement");
      }
    }
  }

  function publishTrustRotationJournal(sourcePath, journalPath) {
    const sourceStat = fs.lstatSync(sourcePath);
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
      throw new Error(`Unsafe Root CA certificate path: ${sourcePath}`);
    }
    const sourceFd = fs.openSync(sourcePath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    let journalFd;
    let ownedStat;
    let failure;
    try {
      const openedStat = fs.fstatSync(sourceFd);
      if (!openedStat.isFile() || String(openedStat.dev) !== String(sourceStat.dev) ||
          String(openedStat.ino) !== String(sourceStat.ino)) {
        throw new Error("Root CA certificate changed while journaling trust rotation");
      }
      const bytes = fs.readFileSync(sourceFd);
      journalFd = fs.openSync(journalPath, "wx", 0o600);
      ownedStat = fs.fstatSync(journalFd);
      fs.writeFileSync(journalFd, bytes);
      fs.fsyncSync(journalFd);
      fs.closeSync(journalFd);
      journalFd = undefined;
      if (platform !== "win32") fs.chmodSync(journalPath, 0o600);
      fsyncParentDirectory(journalPath);
    } catch (error) {
      failure = error;
      if (journalFd !== undefined) {
        try { fs.closeSync(journalFd); } catch { /* preserve publication error */ }
      }
      if (ownedStat) {
        try {
          const current = readFileSnapshot(journalPath, fs);
          if (current.identity.dev === String(ownedStat.dev) && current.identity.ino === String(ownedStat.ino)) {
            removeFileIfUnchanged(journalPath, current, fs);
          }
        } catch { /* retain artifacts on cleanup uncertainty */ }
      }
      throw error;
    } finally {
      try { fs.closeSync(sourceFd); } catch (error) { if (!failure) throw error; }
    }
  }

  return { cleanupPendingTrustRotations, publishTrustRotationJournal };
}

module.exports = { createTrustRotation };
