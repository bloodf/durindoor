/**
 * Bare-Node CommonJS settings boundary: no DB, ESM, OS or process dependencies.
 * Each factory owns its replaceable DB hooks. The optional err callback receives
 * diagnostic strings. getCachedPassword/setCachedPassword callbacks must access
 * the manager's live cache (including globalThis compatibility); when omitted,
 * the adapter keeps a private in-memory cache. Credentials are never persisted.
 * Missing DB hooks retain manager no-op/default behavior; legacy purge failures
 * reject before any supplied or cached password can be returned.
 * @param {{err?: Function, getCachedPassword?: Function, setCachedPassword?: Function}} options
 */
const { isFunction } = require("../shared/utils/typeChecks.cjs");

const DEFAULT_MITM_ROUTER_BASE = "http://localhost:20128";

function createSettingsAdapter(options = {}) {
  function err(message) {
    if (isFunction(options.err)) options.err(message);
  }
  let cachedPassword = null;
  function getCachedPassword() {
    return isFunction(options.getCachedPassword) ? options.getCachedPassword() : cachedPassword;
  }
  function setCachedPassword(password) {
    if (isFunction(options.setCachedPassword)) options.setCachedPassword(password);
    else cachedPassword = password;
  }
  async function resolveMitmRouterBaseUrl() {
    if (!_getSettings) return DEFAULT_MITM_ROUTER_BASE;
    try {
      const s = await _getSettings();
      const raw = s && s.mitmRouterBaseUrl != null ? String(s.mitmRouterBaseUrl).trim() : "";
      if (!raw) return DEFAULT_MITM_ROUTER_BASE;
      const u = new URL(raw);
      if (u.protocol !== "http:" && u.protocol !== "https:") return DEFAULT_MITM_ROUTER_BASE;
      return raw.replace(/\/+$/, "");
    } catch {
      return DEFAULT_MITM_ROUTER_BASE;
    }
  }

  let _getSettings = null;
  let _updateSettings = null;

  function initDbHooks(getSettingsFn, updateSettingsFn) {
    _getSettings = getSettingsFn;
    _updateSettings = updateSettingsFn;
  }

  async function saveMitmSettings(enabled) {
    if (!_updateSettings) return;
    try {
      await _updateSettings({ mitmEnabled: enabled, mitmSudoEncrypted: null });
    } catch (e) {
      err(`Failed to save settings: ${e.message}`);
      throw e;
    }
  }

  async function clearEncryptedPassword() {
    if (!_updateSettings) return;
    try {
      await _updateSettings({ mitmSudoEncrypted: null });
    } catch (e) {
      err(`Failed to clear legacy stored sudo credential: ${e.message}`);
      throw e;
    }
  }

  async function loadEncryptedPassword() {
    if (!_getSettings) return null;
    try {
      const settings = await _getSettings();
      if (settings.mitmSudoEncrypted) {
        if (!_updateSettings) throw new Error("Settings writer unavailable for legacy sudo credential purge");
        await _updateSettings({ mitmSudoEncrypted: null });
      }
      return null;
    } catch (error) {
      err(`Failed to purge legacy stored sudo credential: ${error.message}`);
      throw error;
    }
  }

  async function getInMemoryPassword(provided = null) {
    await loadEncryptedPassword();
    return provided || getCachedPassword() || null;
  }

  async function saveDnsToolState(tool, enabled) {
    if (!_updateSettings || !_getSettings) return;
    try {
      const s = await _getSettings();
      const next = { ...(s.dnsToolEnabled || {}), [tool]: enabled };
      await _updateSettings({ dnsToolEnabled: next });
    } catch (e) {
      err(`Failed to save DNS state: ${e.message}`);
      throw e;
    }
  }

  async function loadDnsToolState() {
    if (!_getSettings) return {};
    try {
      const s = await _getSettings();
      return s.dnsToolEnabled || {};
    } catch {
      return {};
    }
  }

  return {
    initDbHooks,
    saveMitmSettings,
    clearEncryptedPassword,
    loadEncryptedPassword,
    getInMemoryPassword,
    saveDnsToolState,
    loadDnsToolState,
    resolveMitmRouterBaseUrl,
    getCachedPassword,
    setCachedPassword,
    getSettingsHook: () => _getSettings,
    getUpdateSettingsHook: () => _updateSettings
  };
}

module.exports = { createSettingsAdapter };
