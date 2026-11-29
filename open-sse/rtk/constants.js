// RTK port constants (mirror Rust defaults)
export const RAW_CAP = 10 * 1024 * 1024;      // 10 MiB
export const MIN_COMPRESS_SIZE = 500;          // bytes; skip tiny blobs
export const TOOL_OUTPUT_MAX_DEPTH = 8;         // bound native tool-output traversal
export const JSON_GUARD_MAX_LENGTH = 64 * 1024; // bound Gemini tool-output JSON parsing
export const DETECT_WINDOW = 1024;             // autodetect peeks first N chars
export const GIT_DIFF_HUNK_MAX_LINES = 100;    // per-hunk line cap
export const GIT_DIFF_MAX_LINES = 500;         // whole-diff line budget
export const GIT_DIFF_CONTEXT_KEEP = 3;        // last leading context lines per hunk
export const GIT_DIFF_CONTEXT_BUDGET_DIVISOR = 10; // diff-wide leading-context budget divisor
export const GIT_LOG_MAX_LINES = 200;          // gitLog total output line budget
export const GIT_LOG_MAX_COMMITS = 50;         // gitLog commit cap
export const GIT_LOG_BODY_LINES = 3;           // retained message lines per commit
export const STATUS_MAX_FILES = 10;            // known file rows kept per status section
export const STATUS_MAX_UNTRACKED = 10;        // untracked rows kept per status section
export const DEDUP_MIN_RUN = 3;                // adjacent nonblank run threshold
export const DEDUP_LINE_MAX = 2000;            // dedupLog truncation cap

// Rust pipe_cmd.rs parity caps
export const GREP_PER_FILE_MAX = 10;           // match rust: matches.iter().take(10)
// autodetect: share of non-empty lines that must be "path:line:content" hits
// before the content is treated as grep output (a clear majority, not ANY line)
export const GREP_MIN_HIT_RATIO = 0.6;
export const FIND_PER_DIR_MAX = 10;            // match rust: files.iter().take(10)
export const FIND_TOTAL_DIR_MAX = 20;          // match rust: dirs.iter().take(20)

// ls compact_ls (rtk/src/cmds/system/ls.rs)
export const LS_INVENTORY_MAX = 50;            // maximum displayed listing entries
export const LS_NOISE_DIRS = [
  "node_modules", ".git", "target", "__pycache__",
  ".next", "dist", "build", ".cache", ".turbo",
  ".vercel", ".pytest_cache", ".mypy_cache", ".tox",
  ".venv", "venv",
  "env", // Python legacy virtualenv; .env (dotenv) intentionally excluded
  "coverage", ".nyc_output", ".DS_Store", "Thumbs.db",
  ".idea", ".vscode", ".vs", "*.egg-info", ".eggs"
];

// tree filter_tree_output cap (no rust cap, we add one to be safe)
export const TREE_MAX_LINES = 200;

// Cursor Glob "Result of search in '...' (total N files):" list
export const SEARCH_LIST_PER_DIR_MAX = 10;
export const SEARCH_LIST_TOTAL_DIR_MAX = 20;

// Smart truncate (port of filter.rs smart_truncate fallback)
export const SMART_TRUNCATE_MAX_LINES = 300;   // structure-aware line budget
export const SMART_TRUNCATE_MIN_LINES = 300;   // autodetect gate

// readNumbered (files with "  N|content" lines, e.g. Cursor read_file)
export const READ_NUMBERED_MIN_HIT_RATIO = 0.7;
export const READ_NUMBERED_HEAD = 120;
export const READ_NUMBERED_TAIL = 60;
export const READ_NUMBERED_MIN_LINES = 250;

// Filter name strings (Rust parity + JS extras)
export const FILTERS = {
  GIT_DIFF: "git-diff",
  GIT_STATUS: "git-status",
  GIT_LOG: "git-log",
  GREP: "grep",
  FIND: "find",
  LS: "ls",
  TREE: "tree",
  DEDUP_LOG: "dedup-log",
  SMART_TRUNCATE: "smart-truncate",
  READ_NUMBERED: "read-numbered",
  SEARCH_LIST: "search-list",
  TSC: "tsc",
  VITEST: "vitest",
  PHPUNIT: "phpunit",
  BUILD_OUTPUT: "build-output"
};
