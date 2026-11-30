import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRequestDetails: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) },
}));
vi.mock("@/lib/usageDb", () => mocks);

const route = await import("../../src/app/api/usage/request-details/route.js");

function request(params = {}) {
  const query = new URLSearchParams(params).toString();
  return new Request(`http://localhost/api/usage/request-details${query ? `?${query}` : ""}`);
}

// Values the repository's own `new Date(value).toISOString()` conversion rejects.
// Each of them made requestDetailsRepo throw, which the route mapped to a 500.
const INVALID_DATES = [
  "not-a-date",
  "2026-13-01",
  "2026-01-15T25:00:00Z",
  "1700000000000",
];

const STORED_DETAIL = {
  id: "req-1",
  timestamp: "2026-08-14T00:00:00.000Z",
  provider: "openai",
  model: "gpt-4o",
  connectionId: "conn-1",
  status: "success",
  latency: { totalMs: 120 },
  tokens: { input: 10, output: 20 },
  request: { model: "gpt-4o", messages: [{ role: "user", content: "secret prompt" }] },
  providerRequest: { upstream: "secret upstream body" },
  providerResponse: { upstream: "secret upstream response" },
  response: { model: "gpt-4o", choices: [{ message: { content: "secret reply" } }] },
};

/**
 * Dummy repository that mirrors requestDetailsRepo.getRequestDetails at the only
 * boundary this route depends on: the bounds are converted with
 * `new Date(value).toISOString()`, which throws on an unparseable value. No
 * database, network, provider or server is involved.
 */
async function repoLikeGetRequestDetails(filter = {}) {
  if (filter.startDate) new Date(filter.startDate).toISOString();
  if (filter.endDate) new Date(filter.endDate).toISOString();
  return {
    details: [STORED_DETAIL],
    pagination: {
      page: filter.page || 1,
      pageSize: filter.pageSize || 20,
      totalItems: 1,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    },
  };
}

function filterOfCall(index = 0) {
  return mocks.getRequestDetails.mock.calls[index][0];
}

describe("GET /api/usage/request-details date validation (#2831)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRequestDetails.mockImplementation(repoLikeGetRequestDetails);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reproduces the repository boundary that produced the 500", async () => {
    await expect(repoLikeGetRequestDetails({ startDate: "not-a-date" })).rejects.toThrow();
    await expect(repoLikeGetRequestDetails({ endDate: "2026-13-01" })).rejects.toThrow();
    await expect(repoLikeGetRequestDetails({ startDate: "2026-01-15" })).resolves.toBeTruthy();
  });

  it.each(INVALID_DATES)("rejects startDate=%j with 400 before repository access", async (startDate) => {
    const res = await route.GET(request({ startDate, provider: "openai" }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid startDate");
    expect(mocks.getRequestDetails).not.toHaveBeenCalled();
  });

  it.each(INVALID_DATES)("rejects endDate=%j with 400 before repository access", async (endDate) => {
    const res = await route.GET(request({ endDate, provider: "openai" }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid endDate");
    expect(mocks.getRequestDetails).not.toHaveBeenCalled();
  });

  it("rejects an invalid bound even when the other bound is valid", async () => {
    const res = await route.GET(request({ startDate: "2026-01-15", endDate: "not-a-date" }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid endDate");
    expect(mocks.getRequestDetails).not.toHaveBeenCalled();
  });

  it("keeps raw date-only bounds and forwards them unchanged", async () => {
    const res = await route.GET(request({ startDate: "2026-01-15", endDate: "2026-01-31" }));

    expect(res.status).toBe(200);
    expect(mocks.getRequestDetails).toHaveBeenCalledTimes(1);
    expect(filterOfCall()).toEqual(
      expect.objectContaining({ startDate: "2026-01-15", endDate: "2026-01-31" })
    );
  });

  it("keeps raw ISO bounds and forwards them unchanged", async () => {
    const res = await route.GET(request({
      startDate: "2026-01-15T10:00:00Z",
      endDate: "2026-01-31T23:59:59.999Z",
    }));

    expect(res.status).toBe(200);
    expect(filterOfCall()).toEqual(
      expect.objectContaining({
        startDate: "2026-01-15T10:00:00Z",
        endDate: "2026-01-31T23:59:59.999Z",
      })
    );
  });

  it("keeps the other date spellings the repository already converts", async () => {
    // This boundary mirrors the repository conversion, not the stricter calendar
    // rule of /api/usage/history: a rollover such as 2026-02-30 is still a date
    // the repository accepts, so it must keep working here.
    for (const value of ["2026", "2026-02-30", "2026-01-15T10:00:00+02:00"]) {
      vi.clearAllMocks();
      mocks.getRequestDetails.mockImplementation(repoLikeGetRequestDetails);

      const res = await route.GET(request({ startDate: value, endDate: value }));

      expect(res.status).toBe(200);
      expect(filterOfCall()).toEqual(expect.objectContaining({ startDate: value, endDate: value }));
    }
  });

  it("omits the date filters when both parameters are absent", async () => {
    const res = await route.GET(request());

    expect(res.status).toBe(200);
    expect(filterOfCall()).toEqual({ page: 1, pageSize: 20 });
    expect("startDate" in filterOfCall()).toBe(false);
    expect("endDate" in filterOfCall()).toBe(false);
  });

  it("treats empty date parameters as absent instead of rejecting them", async () => {
    const res = await route.GET(request({ startDate: "", endDate: "" }));

    expect(res.status).toBe(200);
    expect("startDate" in filterOfCall()).toBe(false);
    expect("endDate" in filterOfCall()).toBe(false);
  });

  it("keeps pagination and payload redaction intact", async () => {
    mocks.getRequestDetails.mockImplementation(async () => ({
      details: [STORED_DETAIL],
      pagination: { page: 2, pageSize: 10, totalItems: 42, totalPages: 5, hasNext: true, hasPrev: true },
    }));

    const res = await route.GET(request({ page: "2", pageSize: "10", startDate: "2026-01-15" }));

    expect(res.status).toBe(200);
    expect(res.body.pagination).toEqual({
      page: 2, pageSize: 10, totalItems: 42, totalPages: 5, hasNext: true, hasPrev: true,
    });
    const detail = res.body.details[0];
    expect(detail.request).toEqual({ redacted: true, version: 1, present: true, type: "object" });
    expect(detail.id).toBe("req-1");
    expect(JSON.stringify(res.body)).not.toMatch(/secret prompt|secret upstream body|secret upstream response|secret reply/);
  });

  it("maps a rejected repository call to 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getRequestDetails.mockRejectedValue(new Error("database is locked"));

    const res = await route.GET(request({ startDate: "2026-01-15" }));

    expect(res.status).toBe(500);
    expect(res.body.error).toBe("Failed to fetch request details");
    expect(mocks.getRequestDetails).toHaveBeenCalledTimes(1);
  });
});
