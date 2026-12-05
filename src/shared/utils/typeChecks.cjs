/**
 * Compatibility re-export for app, MITM and sidecar callers. The CommonJS
 * predicates live in open-sse so the core never requires from src/. Any copied
 * layout that ships this file must also ship open-sse/utils/typeChecks.cjs.
 */
"use strict";

module.exports = require("../../../open-sse/utils/typeChecks.cjs");
