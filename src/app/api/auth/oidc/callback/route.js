import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  exchangeOidcCode,
  fetchOidcDiscovery,
  getOidcRuntimeConfig,
  checkOidcIdentityAllowed,
  getPublicOrigin,
  pickOidcDisplayName,
  pickOidcEmail,
  verifyOidcIdToken,
} from "@/lib/auth/oidc";
import { setDashboardAuthCookie } from "@/lib/auth/dashboardSession";
import { timingSafeCompare } from "@/shared/utils/timingSafeCompare";
import { getSettings } from "@/lib/localDb";

function clearOidcCookies(cookieStore) {
  cookieStore.delete("oidc_state");
  cookieStore.delete("oidc_nonce");
  cookieStore.delete("oidc_code_verifier");
}

export async function GET(request) {
  const url = new URL(request.url);
  const error = url.searchParams.get("error");
  if (error) {
    return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=${encodeURIComponent(error)}`, getPublicOrigin(request)));
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=oidc_missing_code`, getPublicOrigin(request)));
  }

  const cookieStore = await cookies();
  const storedState = cookieStore.get("oidc_state")?.value;
  const storedNonce = cookieStore.get("oidc_nonce")?.value;
  const codeVerifier = cookieStore.get("oidc_code_verifier")?.value;

  if (!storedState || !storedNonce || !codeVerifier || !timingSafeCompare(storedState, state)) {
    clearOidcCookies(cookieStore);
    return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=oidc_invalid_state`, getPublicOrigin(request)));
  }

  try {
    const config = await getOidcRuntimeConfig();
    if (!config) {
      clearOidcCookies(cookieStore);
      return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=oidc_not_configured`, getPublicOrigin(request)));
    }

    const discovery = await fetchOidcDiscovery(config.issuerUrl);
    // #2808: the discovery document is bound to the configured issuer. A
    // document that declares a different issuer was refused above, before any
    // token exchange. The declared issuer is kept because it may differ from
    // the configured URL by a trailing slash that the provider also signs
    // into the `iss` claim.
    const discoveredIssuer = discovery.issuer || config.issuerUrl;
    const redirectUri = `${getPublicOrigin(request)}${request.nextUrl?.basePath || ""}/api/auth/oidc/callback`;
    const tokenData = await exchangeOidcCode({
      tokenEndpoint: discovery.token_endpoint,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      redirectUri,
      codeVerifier,
    });

    if (!tokenData.id_token) {
      throw new Error("OIDC provider did not return an id_token");
    }

    const payload = await verifyOidcIdToken({
      idToken: tokenData.id_token,
      issuer: discoveredIssuer,
      // Bind the session to the operator's issuer: refuse a token whose
      // issuer is not the configured one, even if a discovery document for
      // another issuer slipped through.
      configuredIssuer: config.issuerUrl,
      audience: config.clientId,
      jwksUri: discovery.jwks_uri,
      nonce: storedNonce,
    });

    clearOidcCookies(cookieStore);
    // Authorization: only allowlisted identities become operators (#2195).
    const settings = await getSettings();
    const access = checkOidcIdentityAllowed(payload, settings);
    if (!access.allowed) {
      return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=${access.reason}`, getPublicOrigin(request)));
    }
    await setDashboardAuthCookie(cookieStore, request, {
      oidc: true,
      mfa: "oidc",
      oidcSub: payload.sub || null,
      oidcEmail: pickOidcEmail(payload) || null,
      oidcName: pickOidcDisplayName(payload),
    });

    return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/dashboard`, getPublicOrigin(request)));
  } catch (error) {
    clearOidcCookies(cookieStore);
    return NextResponse.redirect(new URL(`${request.nextUrl?.basePath || ""}/login?error=${encodeURIComponent(error.message || "oidc_callback_failed")}`, getPublicOrigin(request)));
  }
}
