import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isFunction, isString } from "../utils/typeChecks.js";

const NATIVE_LIBRARY_PATH_ENV = "DURINDOOR_TLS_NATIVE_LIBRARY_PATH";

/**
 * Writable cache directory for tls-client-node's native binary.
 *
 * Without an explicit `downloadDir`, the library defaults to its own package
 * `node_modules/tls-client-node/bin`, which is root-owned on global installs
 * and fails with EACCES for normal users (OmniRoute #8579).
 *
 * Callback boundary (#2255/#2314): the core never imports the app data-dir
 * module. The host passes a synchronous `getDataDir` callback (the app binding
 * lives in `src/sse/services/tlsRuntime.js`); there is no fallback when it is
 * missing, so an unwired caller fails loudly instead of guessing a directory.
 *
 * @param {{getDataDir?: () => string}} [runtime]
 * @returns {string}
 * @throws {TypeError} when the callback is missing or does not return a non-empty string.
 */
export function resolveTlsClientDownloadDir({ getDataDir } = {}) {
  if (!isFunction(getDataDir)) {
    throw new TypeError("resolveTlsClientDownloadDir requires a synchronous getDataDir callback");
  }
  const dataDir = getDataDir();
  if (!isString(dataDir) || dataDir.length === 0) {
    throw new TypeError("getDataDir must synchronously return a non-empty directory path");
  }
  return join(dataDir, "tls-client", "bin");
}

/** Return `value` unchanged if it is an absolute path to a readable regular file, else throw. */
function requireNativeLibraryFile(value) {
  const reject = (reason, cause) => {
    throw new Error(`${NATIVE_LIBRARY_PATH_ENV} ${reason}`, { cause });
  };
  if (!isAbsolute(value)) reject("must be an absolute path to the tls-client native library");
  try {
    // Both calls follow symlinks, so a link to a readable file is accepted.
    if (!statSync(value).isFile()) reject(`is not a regular file: ${value}`);
    accessSync(value, constants.R_OK);
  } catch (err) {
    if (!err.code) throw err;
    reject(`cannot be read (${err.code}): ${value}`, err);
  }
  return value;
}

/**
 * Constructor options for tls-client-node's native runtime.
 *
 * `DURINDOOR_TLS_NATIVE_LIBRARY_PATH`, when set, names the library to load. It
 * must be an absolute path to a readable regular file (symlinks allowed); an
 * empty or unusable value throws instead of falling back. The result then
 * carries `nativeLibraryPath` and no `downloadDir`, so tls-client-node loads
 * that file without resolving the data directory or downloading anything.
 *
 * When unset, `DURINDOOR_INSTALL_METHOD=nix` throws because a Nix package must
 * supply the library. Every other install method keeps the download into
 * {@link resolveTlsClientDownloadDir}, which is the only branch that calls the
 * host's `getDataDir` callback. Both errors above are raised before it, so an
 * explicit library path or a Nix install never touches the data directory.
 *
 * @param {{getDataDir?: () => string}} [runtime] required only in download mode.
 * @returns {{runtimeMode: "native", nativeLibraryPath: string} | {runtimeMode: "native", downloadDir: string}}
 * @throws {Error} naming the variable when the library path is invalid or missing under Nix.
 * @throws {TypeError} in download mode when no usable `getDataDir` callback was supplied.
 */
export function buildNativeTlsClientOptions({ getDataDir } = {}) {
  const libraryPath = process.env[NATIVE_LIBRARY_PATH_ENV];
  if (libraryPath !== undefined) {
    return { runtimeMode: "native", nativeLibraryPath: requireNativeLibraryFile(libraryPath) };
  }
  if (process.env.DURINDOOR_INSTALL_METHOD === "nix") {
    throw new Error(`${NATIVE_LIBRARY_PATH_ENV} is required when DURINDOOR_INSTALL_METHOD=nix`);
  }
  return {
    runtimeMode: "native",
    downloadDir: resolveTlsClientDownloadDir({ getDataDir }),
  };
}
