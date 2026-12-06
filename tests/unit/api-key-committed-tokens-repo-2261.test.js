// #2261: getCommittedApiKeyTokensSync reads committed lifetime tokens through the sync
// adapter. The driver is mocked; the repository function is the real one.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ getAdapterSync: vi.fn() }));
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: vi.fn(), getAdapterSync: state.getAdapterSync }));

import { getCommittedApiKeyTokensSync } from "../../src/lib/db/repos/apiKeyUsageTotalsRepo.js";

describe("getCommittedApiKeyTokensSync", () => {
  let get;

  beforeEach(() => {
    get = vi.fn();
    state.getAdapterSync.mockReset();
    state.getAdapterSync.mockReturnValue({ get });
  });

  it("returns the committed total from the matching row, synchronously", () => {
    get.mockReturnValue({ totalTokens: 42 });

    const result = getCommittedApiKeyTokensSync("key-1");

    expect(result).toBe(42);
    expect(get).toHaveBeenCalledWith("SELECT totalTokens FROM apiKeyUsageTotals WHERE apiKeyId = ?", ["key-1"]);
  });

  it("returns 0 when the key has no row", () => {
    get.mockReturnValue(undefined);

    expect(getCommittedApiKeyTokensSync("missing")).toBe(0);
  });

  it("returns 0 when the totals table does not exist yet", () => {
    get.mockImplementation(() => {
      throw new Error("SQLITE_ERROR: no such table: apiKeyUsageTotals");
    });

    expect(getCommittedApiKeyTokensSync("key-1")).toBe(0);
  });

  it("rethrows any other storage error", () => {
    const failure = new Error("database disk image is malformed");
    get.mockImplementation(() => {
      throw failure;
    });

    expect(() => getCommittedApiKeyTokensSync("key-1")).toThrow(failure);
  });
});
