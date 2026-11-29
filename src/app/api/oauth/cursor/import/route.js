import { NextResponse } from "next/server";
import { CursorService } from "@/lib/oauth/services/cursor";
import { findAndReadCursorLocalAuth } from "@/lib/oauth/services/cursorLocalStore.js";
import {
  CURSOR_IMPORT_REFRESH_FIELD,
  cursorImportConnectionValues,
  findCursorAccountConnection,
  normalizeCursorImportRefreshToken } from
"@/lib/oauth/providerParity/cursor/index.js";
import { createProviderConnection, getProviderConnections, updateProviderConnection } from "@/lib/localDb";
import { isString } from "../../../../../shared/utils/typeChecks.js";

const CURSOR_REFRESH_SIGNOUT_NOTICE = "Attaching a refresh token lets DurinDoor renew this session. Renewal may sign the source Cursor IDE out.";

/**
 * POST /api/oauth/cursor/import
 * Import and validate access token from Cursor IDE's local SQLite database
 *
 * Request body:
 * - accessToken: string - Access token from cursorAuth/accessToken
 * - machineId: string - Machine ID from storage.serviceMachineId
 * - cachedEmail: string - Optional email from cursorAuth/cachedEmail
 */
export async function POST(request) {
  try {
    const body = await request.json();
    const { accessToken, machineId, cachedEmail: bodyCachedEmail } = body;

    if (!accessToken || !isString(accessToken)) {
      return NextResponse.json(
        { error: "Access token is required" },
        { status: 400 }
      );
    }

    if (!machineId || !isString(machineId)) {
      return NextResponse.json(
        { error: "Machine ID is required" },
        { status: 400 }
      );
    }

    const cursorService = new CursorService();

    // Validate token by making API call
    const tokenData = await cursorService.validateImportToken(
      accessToken.trim(),
      machineId.trim()
    );

    let cachedEmail = isString(bodyCachedEmail) ? bodyCachedEmail.trim() : null;
    if (!cachedEmail) {
      try {
        const localAuth = await findAndReadCursorLocalAuth();
        cachedEmail = localAuth?.cachedEmail || null;
      } catch {

        // Local DB lookup is best-effort.
      }}

    const identity = cursorService.resolveIdentity({
      accessToken: tokenData.accessToken,
      cachedEmail
    });

    const refresh = normalizeCursorImportRefreshToken(body.refreshToken);
    const values = cursorImportConnectionValues({
      tokenData,
      identity,
      refreshToken: refresh,
      now: Date.now()
    });
    // Access-token-only import creates a new row and does not replace an IDE session.
    // An explicit refresh token may update the matching Cursor account.
    let connection = null;
    if (refresh && values.providerSpecificData.accountId) {
      const existing = findCursorAccountConnection(
        await getProviderConnections({ provider: "cursor" }),
        values.providerSpecificData.accountId
      );
      if (existing) {
        values.providerSpecificData = { ...existing.providerSpecificData, ...values.providerSpecificData };
        connection = await updateProviderConnection(existing.id, values, { replacesCredential: true });
      }
    }
    if (!connection) {
      connection = await createProviderConnection({
        provider: "cursor",
        authType: "oauth",
        ...values
      });
    }

    return NextResponse.json({
      success: true,
      connection: {
        id: connection.id,
        provider: connection.provider,
        email: connection.email
      }
    });
  } catch (error) {
    console.log("Cursor import token error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

/**
 * GET /api/oauth/cursor/import
 * Get instructions for importing Cursor token
 */
export async function GET() {
  const cursorService = new CursorService();
  const instructions = cursorService.getTokenStorageInstructions();

  return NextResponse.json({
    provider: "cursor",
    method: "import_token",
    instructions,
    requiredFields: [
    {
      name: "accessToken",
      label: "Access Token",
      description: "From cursorAuth/accessToken in state.vscdb",
      type: "textarea"
    },
    {
      name: "machineId",
      label: "Machine ID",
      description: "From storage.serviceMachineId in state.vscdb",
      type: "text"
    },
    CURSOR_IMPORT_REFRESH_FIELD],
    notice: CURSOR_REFRESH_SIGNOUT_NOTICE
  });
}