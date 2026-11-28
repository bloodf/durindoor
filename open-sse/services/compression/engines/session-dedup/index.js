/**
 * session-dedup compression engine (R11 / N2 / TO1)
 *
 * Content-addressed cross-turn deduplication, inspired by the TokenMizer
 * session-graph + line-dedup blueprint (arXiv 2606.06337) and sqz prior-art.
 *
 * Algorithm (two-pass, suffix-block content-addressed):
 *   Pass 1 — scan all non-system messages. For each message, enumerate suffix
 *             line blocks (lines[start..end-of-message]) that meet minBlockChars
 *             and minBlockLines. Hash each block. Record the first turn that
 *             owns each hash.
 *   Pass 2 — between text entries, find blocks whose hash was first seen in a
 *             STRICTLY EARLIER turn (owner turn index j < this entry's turn).
 *             Replace the LONGEST such block's text with
 *             `[dedup:ref sha=<24hex>]`. First occurrence is always kept intact.
 *             A single text entry keeps the existing within-message branch.
 *
 * Entry identity vs turn order: every text entry carries two separate fields.
 *   - `entryId` — collision-free replacement key (string content: `s:<turn>`;
 *     text part: `p:<turn>:<part>`). The id contains the turn index, and a part
 *     id also contains the part index, so keys do not collide. Those embedded
 *     indices are not ordering values.
 *   - `turnIdx` — the original message index. Strict earlier-turn applies
 *     between entries by comparing `turnIdx`, not by reading the id.
 *
 * Greedy, longest-first replacement: sort duplicate blocks by length descending;
 * replace the longest block first so shorter overlapping candidates are skipped.
 *
 * Conservative guards:
 *   - Never touch `role: "system"`.
 *   - Never touch multipart content parts other than `type: "text"`.
 *   - Only dedup blocks ≥ minBlockChars (default 80 chars) AND ≥ MIN_BLOCK_LINES lines.
 *   - First occurrence is ALWAYS kept intact; only later identical occurrences are replaced.
 *   - Between entries, a turn does not replace itself. The single-entry
 *     within-message branch remains.
 */

import crypto from "node:crypto";
import { createCompressionStats } from "../../stats.js";
import { runFuzzyPass } from "./fuzzy.js";
import { isBoolean, isNumber, isObject, isString } from "../../../../../src/shared/utils/typeChecks.js";

const ENGINE_ID = "session-dedup";
const DEFAULT_MIN_BLOCK_CHARS = 80;
const MIN_BLOCK_LINES = 3;

function hashBlock(text) {
  // 24 hex / 96 bits — collision-resistant. Pass 2 additionally verifies block equality
  // before substituting, so a collision can never cause corruption.
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 24);
}

function findSuffixBlocks(lines, minBlockChars) {
  const n = lines.length;
  const seen = new Set();
  const results = [];

  for (let start = 0; start < n; start++) {
    const block = lines.slice(start).join("\n");
    const blockLines = n - start;
    if (blockLines >= MIN_BLOCK_LINES && block.length >= minBlockChars && !seen.has(block)) {
      seen.add(block);
      results.push({ block, startLine: start });
    }
  }
  return results;
}

/**
 * Qualifying suffix blocks of `text` (same rules as findSuffixBlocks), longest first.
 * Each carries its start offset and a chained key: sha256(next key + NUL + line).
 */
function indexSuffixBlocks(text, minBlockChars) {
  const lines = text.split("\n");
  const n = lines.length;
  const offsets = new Array(n);
  for (let i = 0, offset = 0; i < n; i++) {
    offsets[i] = offset;
    offset += lines[i].length + 1;
  }
  const results = [];
  let key = "";
  for (let start = n - 1; start >= 0; start--) {
    key = crypto.createHash("sha256").update(key).update("\0").update(lines[start]).digest("hex");
    const offset = offsets[start];
    if (n - start >= MIN_BLOCK_LINES && text.length - offset >= minBlockChars) results.push({ key, offset });
  }
  return results.reverse();
}

function dedupeWithinMessage(text, minBlockChars) {
  const lines = text.split("\n");
  const blocks = findSuffixBlocks(lines, minBlockChars);

  if (blocks.length < 2) return { deduped: text, changed: false };

  const blockFreq = new Map();
  for (const { block } of blocks) {
    blockFreq.set(block, (blockFreq.get(block) || 0) + 1);
  }

  const sortedBlocks = [...blocks].sort((a, b) => {
    const freqDiff = (blockFreq.get(b.block) || 0) - (blockFreq.get(a.block) || 0);
    return freqDiff !== 0 ? freqDiff : b.block.length - a.block.length;
  });

  let result = text;
  let changed = false;

  for (const { block } of sortedBlocks) {
    const occurrences = (
    result.match(new RegExp(block.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).
    length;
    if (occurrences < 2) continue;

    const sha = hashBlock(block);
    const marker = `[dedup:ref sha=${sha}]`;
    let count = 0;
    result = result.replace(new RegExp(block.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), () => {
      count++;
      return count === 1 ? block : marker;
    });
    changed = true;
  }

  return { deduped: result, changed };
}

/**
 * Collision-free identity of a text entry, used to look up its replacement.
 * The id contains the turn index (`s:<turn>`, `p:<turn>:<part>`) so a part
 * cannot collide with a string message. It is not an ordering value.
 */
const stringEntryId = (turnIdx) => `s:${turnIdx}`;
const partEntryId = (turnIdx, partIdx) => `p:${turnIdx}:${partIdx}`;

function dedupMessageTexts(entries, minBlockChars) {
  const deduped = new Map();
  let dedupCount = 0;

  if (entries.length === 1) {
    const { text, entryId } = entries[0];
    const { deduped: dedupedText, changed } = dedupeWithinMessage(text, minBlockChars);
    if (changed) {
      deduped.set(entryId, dedupedText);
      dedupCount++;
    }
    return { deduped, dedupCount };
  }

  // Suffix blocks are keyed by a chained hash (one sha256 per line), so the scan is
  // linear in message size instead of materializing and hashing every suffix.
  const indexed = entries.map((entry) => ({ ...entry, suffixes: indexSuffixBlocks(entry.text, minBlockChars) }));
  const firstSeen = new Map();
  for (const { turnIdx, text, suffixes } of indexed) {
    for (const { key, offset } of suffixes) {
      // The first turn that owns a block keeps it; later turns inherit the owner.
      if (!firstSeen.has(key)) firstSeen.set(key, { ownerTurnIdx: turnIdx, text, offset });
    }
  }

  for (const { entryId, turnIdx, text, suffixes } of indexed) {
    // Suffixes are ordered longest-first; replace the longest block first seen in an
    // earlier turn. Comparing the text guards against a key collision.
    const dup = suffixes.find(({ key, offset }) => {
      const owner = firstSeen.get(key);
      return owner && owner.ownerTurnIdx < turnIdx && owner.text.slice(owner.offset) === text.slice(offset);
    });
    if (!dup) continue;

    const block = text.slice(dup.offset);
    const idx = text.indexOf(block);
    const marker = `[dedup:ref sha=${hashBlock(block)}]`;
    deduped.set(entryId, text.slice(0, idx) + marker + text.slice(idx + block.length));
    dedupCount++;
  }

  return { deduped, dedupCount };
}

/**
 * Text entries of one message. `entryId` is the replacement-map key. It contains
 * the turn index but is not an ordering value. `turnIdx` is the original message
 * index used when a later entry checks for a strictly earlier owner.
 */
function collectTextEntries(msg, turnIdx) {
  if (msg.role === "system") return [];

  if (isString(msg.content)) {
    return [{ entryId: stringEntryId(turnIdx), turnIdx, text: msg.content }];
  }

  if (Array.isArray(msg.content)) {
    const entries = [];
    for (let p = 0; p < msg.content.length; p++) {
      const part = msg.content[p];
      if (part["type"] === "text" && isString(part["text"])) {
        entries.push({ entryId: partEntryId(turnIdx, p), turnIdx, text: part["text"] });
      }
    }
    return entries;
  }

  return [];
}

function processMessages(messages, minBlockChars) {
  const entries = [];
  for (let i = 0; i < messages.length; i++) {
    const textEntries = collectTextEntries(messages[i], i);
    // One push per entry. Spreading the part list is a positional argument
    // list and throws RangeError before any dedup work.
    for (let entryIndex = 0; entryIndex < textEntries.length; entryIndex++) {
      entries.push(textEntries[entryIndex]);
    }
  }

  if (entries.length === 0) {
    return { messages, dedupCount: 0 };
  }

  const { deduped, dedupCount } = dedupMessageTexts(entries, minBlockChars);

  if (dedupCount === 0) {
    return { messages, dedupCount: 0 };
  }

  const result = messages.map((msg, i) => {
    if (msg.role === "system") return { ...msg };

    if (isString(msg.content)) {
      const replacement = deduped.get(stringEntryId(i));
      return replacement !== undefined ? { ...msg, content: replacement } : { ...msg };
    }

    if (Array.isArray(msg.content)) {
      let changed = false;
      const newContent = msg.content.map((part, p) => {
        if (part["type"] !== "text" || !isString(part["text"])) return part;
        const replacement = deduped.get(partEntryId(i, p));
        if (replacement !== undefined) {
          changed = true;
          return { ...part, text: replacement };
        }
        return part;
      });
      return changed ? { ...msg, content: newContent } : { ...msg };
    }

    return { ...msg };
  });

  return { messages: result, dedupCount };
}

const SESSION_DEDUP_SCHEMA = [
{
  key: "enabled",
  type: "boolean",
  label: "Enabled",
  defaultValue: true
},
{
  key: "minBlockChars",
  type: "number",
  label: "Minimum block characters",
  description: "Minimum character count for a suffix block to be a dedup candidate.",
  defaultValue: DEFAULT_MIN_BLOCK_CHARS,
  min: 1,
  max: 100000
},
{
  key: "fuzzy",
  type: "boolean",
  label: "Fuzzy near-duplicate dedup",
  description:
  "Opt-in: replace whole messages ~85%+ similar to an earlier one with a recoverable CCR marker.",
  defaultValue: false
}];


function validateSessionDedupConfig(config) {
  const errors = [];
  if (config["enabled"] !== undefined && !isBoolean(config["enabled"])) {
    errors.push("enabled must be a boolean");
  }
  if (config["minBlockChars"] !== undefined) {
    const v = config["minBlockChars"];
    if (!isNumber(v) || !Number.isFinite(v) || v < 1) {
      errors.push("minBlockChars must be a positive number");
    }
  }
  if (config["fuzzy"] !== undefined) {
    const f = config["fuzzy"];
    if (isObject(f) && f !== null) {
      const fe = f["enabled"];
      if (fe !== undefined && !isBoolean(fe)) errors.push("fuzzy.enabled must be a boolean");
    } else if (!isBoolean(f)) {
      errors.push("fuzzy must be an object { enabled } or a boolean");
    }
  }
  return { valid: errors.length === 0, errors };
}

export const sessionDedupEngine = {
  id: ENGINE_ID,
  name: "Session Dedup",
  description:
  "Content-addressed cross-turn deduplication: replaces repeated multi-line blocks " +
  "with short reference markers (R11/N2/TO1, TokenMizer blueprint).",
  icon: "content_copy",
  targets: ["messages"],
  stackable: true,
  stackPriority: 3,
  metadata: {
    id: ENGINE_ID,
    name: "Session Dedup",
    description:
    "Content-addressed cross-turn deduplication: replaces repeated multi-line blocks with short reference markers.",
    inputScope: "messages",
    targetLatencyMs: 1,
    supportsPreview: true,
    stable: true
  },

  apply(body, options) {
    const stepConfig = options?.stepConfig ?? {};

    if (stepConfig["enabled"] === false) {
      return { body, compressed: false, stats: null };
    }

    const minBlockChars =
    isNumber(stepConfig["minBlockChars"]) ?
    stepConfig["minBlockChars"] :
    DEFAULT_MIN_BLOCK_CHARS;

    const messages = body["messages"];
    if (!Array.isArray(messages) || messages.length === 0) {
      return { body, compressed: false, stats: null };
    }

    const start = performance.now();
    const { messages: exactMessages, dedupCount } = processMessages(messages, minBlockChars);

    const { messages: finalMessages, fuzzyCount } = runFuzzyPass(
      exactMessages,
      stepConfig,
      minBlockChars,
      options?.principalId
    );

    if (dedupCount + fuzzyCount === 0) {
      return { body, compressed: false, stats: null };
    }

    const newBody = { ...body, messages: finalMessages };
    const durationMs = Math.round(performance.now() - start);
    const techniques = ["session-dedup"];
    if (fuzzyCount > 0) techniques.push("fuzzy-dedup");
    const rules = [];
    if (dedupCount > 0) rules.push(`deduplicated-${dedupCount}-blocks`);
    if (fuzzyCount > 0) rules.push(`fuzzy-${fuzzyCount}-blocks`);
    const stats = createCompressionStats(body, newBody, "stacked", techniques, rules, durationMs);
    return { body: newBody, compressed: true, stats };
  },

  compress(body, config) {
    return this.apply(body, { stepConfig: config ?? {} });
  },

  getConfigSchema() {
    return SESSION_DEDUP_SCHEMA;
  },

  validateConfig(config) {
    return validateSessionDedupConfig(config);
  }
};