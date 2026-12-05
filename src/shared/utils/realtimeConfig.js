/**
 * Compatibility facade. The realtime limits are owned by the core module
 * `open-sse/config/realtimeLimits.cjs`; this path keeps existing app-root
 * `require()`s working and exports the same object. Add or change limits there.
 *
 * The packaging manifest copies this file and `open-sse/` into the standalone
 * bundle, so both must keep their repo-relative layout.
 */

"use strict";

module.exports = require("../../../open-sse/config/realtimeLimits.cjs");
