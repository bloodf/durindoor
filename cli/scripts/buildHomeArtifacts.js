"use strict";

const fs = require("fs");
const path = require("path");
const { isObject, isString } = require("../../src/shared/utils/typeChecks.cjs");

/** Match the private build HOME as a complete POSIX or Windows path segment. */
function hasBuildHomeSegment(value) {
  return value.split(/[\\/]/).includes(".build-home");
}

function walk(dir, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    visit(file, entry);
    if (entry.isDirectory()) walk(file, visit);
  }
}

function readTrace(file) {
  const trace = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!trace || !isObject(trace) || Array.isArray(trace) ||
      !Array.isArray(trace.files) || !trace.files.every(isString)) {
    throw new Error(`Invalid trace file: ${file}`);
  }
  return trace;
}

/** Remove build-HOME references from NFT traces while retaining other trace metadata. */
function scrubBuildHomeTraces(dir) {
  walk(dir, (file, entry) => {
    if (!entry.isFile() || !entry.name.endsWith(".nft.json")) return;
    const trace = readTrace(file);
    const files = trace.files.filter(item => !hasBuildHomeSegment(item));
    if (files.length !== trace.files.length) {
      trace.files = files;
      fs.writeFileSync(file, JSON.stringify(trace));
    }
  });
}

/** Fail packaging if a private build-HOME path or trace reference survives staging. */
function assertNoBuildHomeArtifacts(dir) {
  if (hasBuildHomeSegment(dir)) throw new Error(`Build HOME artifact: ${dir}`);
  walk(dir, (file, entry) => {
    if (entry.name === ".build-home") throw new Error(`Build HOME artifact: ${file}`);
    if (entry.isSymbolicLink()) throw new Error(`Unexpected staged symlink: ${file}`);
    if (entry.isFile() && entry.name.endsWith(".nft.json") && readTrace(file).files.some(hasBuildHomeSegment)) {
      throw new Error(`Build HOME trace reference: ${file}`);
    }
  });
}

module.exports = { hasBuildHomeSegment, scrubBuildHomeTraces, assertNoBuildHomeArtifacts };
