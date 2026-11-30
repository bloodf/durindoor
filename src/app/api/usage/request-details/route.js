import { NextResponse } from "next/server";
import { getRequestDetails } from "@/lib/usageDb";
import { runtimeTypeName } from "@/shared/utils/typeChecks.js";

const PAYLOAD_FIELDS = ["request", "providerRequest", "providerResponse", "response"];
const PAYLOAD_TYPES = new Set(["none", "string", "object", "array", "bytes", "buffer", "stream", "boolean", "number"]);
const DATE_FILTER_KEYS = ["startDate", "endDate"];

/**
 * Route-boundary date validation for the startDate/endDate query parameters.
 *
 * The repository converts those bounds with `new Date(value).toISOString()`,
 * which throws on an unparseable value and would surface as a 500. This
 * rejects exactly the values that conversion rejects, before any repository
 * access, so the spellings the repository already accepts (including
 * date-only, ISO, offset and other `new Date()`-parsable forms), the
 * empty/absent behaviour and the raw filter values handed to the repository
 * all stay unchanged.
 *
 * @param {string | null} value raw query value; null when the parameter is absent
 * @returns {boolean} true when the value is absent or convertible to an ISO string
 */
function isConvertibleDate(value) {
  if (value === null || value === "") return true;
  try {
    new Date(value).toISOString();
    return true;
  } catch {
    return false;
  }
}

function safePayloadMetadata(value) {
  const storedMetadata = value?.redacted === true && value?.version === 1;
  const present = storedMetadata ? value.present === true : value != null;
  const inferredType = value == null ? "none" : runtimeTypeName(value);
  const type = storedMetadata && PAYLOAD_TYPES.has(value.type) ? value.type : inferredType;
  const metadata = {
    redacted: true,
    version: 1,
    present,
    type
  };
  if (storedMetadata && Number.isSafeInteger(value.bytes) && value.bytes >= 0) metadata.bytes = value.bytes;
  return metadata;
}

function redactPayloads(result) {
  return {
    ...result,
    details: result.details.map((detail) => ({
      ...detail,
      ...Object.fromEntries(PAYLOAD_FIELDS.map((field) => [field, safePayloadMetadata(detail[field])]))
    }))
  };
}

/**
 * GET /api/usage/request-details
 * Query parameters: page, pageSize (1-100), provider, model, connectionId, status, startDate, endDate
 */
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    
    const rawPage = searchParams.get("page");
    const page = rawPage === null ? 1 : Number(rawPage);
    const rawPageSize = searchParams.get("pageSize");
    const pageSize = rawPageSize === null ? 20 : Number(rawPageSize);
    const provider = searchParams.get("provider");
    const model = searchParams.get("model");
    const connectionId = searchParams.get("connectionId");
    const status = searchParams.get("status");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    
    if (!Number.isInteger(page) || page < 1) {
      return NextResponse.json(
        { error: "page must be an integer >= 1" },
        { status: 400 }
      );
    }

    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return NextResponse.json(
        { error: "pageSize must be an integer in [1,100]" },
        { status: 400 }
      );
    }

    for (const key of DATE_FILTER_KEYS) {
      if (!isConvertibleDate(searchParams.get(key))) {
        return NextResponse.json(
          { error: `Invalid ${key}` },
          { status: 400 }
        );
      }
    }

    const filter = {
      page,
      pageSize
    };
    
    if (provider) filter.provider = provider;
    if (model) filter.model = model;
    if (connectionId) filter.connectionId = connectionId;
    if (status) filter.status = status;
    if (startDate) filter.startDate = startDate;
    if (endDate) filter.endDate = endDate;
    
    const result = await getRequestDetails(filter);
    return NextResponse.json(redactPayloads(result));
  } catch (error) {
    console.error("[API] Failed to get request details:", error);
    return NextResponse.json(
      { error: "Failed to fetch request details" },
      { status: 500 }
    );
  }
}
