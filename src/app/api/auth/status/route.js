import { loginState } from "../passkey/service";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSettings } from "@/lib/localDb";
import { isOidcConfigured, isOidcAuthMode } from "@/lib/auth/oidc";
import {
  getDashboardAuthSession,
  isUsingDefaultPassword,
} from "@/lib/auth/dashboardSession";
import { isMfaEnabled } from "@/lib/auth/mfa";

export const dynamic = "force-dynamic";

/**
 * Login bootstrap contract: reports the session state and whether the literal
 * built-in password is active and which login methods are available.
 */
export async function GET(request) {
  try {
    const settings = await getSettings();
    const passkeys = await loginState(request, settings);
    const cookieStore = await cookies();
    const session = await getDashboardAuthSession(cookieStore.get("auth_token")?.value);
    const requireLogin = settings.requireLogin !== false;
    const authMode = settings.authMode || "password";
    const oidcName = String(session?.oidcName || "").trim();
    const oidcEmail = String(session?.oidcEmail || "").trim();
    const displayName = oidcName || oidcEmail || (session?.oidc ? "OIDC user" : "Password user");
    const loginMethod = session?.passkey ? "Passkey" : session?.oidc ? "OIDC" : "Password";
    const usingDefaultPassword = await isUsingDefaultPassword(settings);

    return NextResponse.json({
      requireLogin,
      authMode,
      mfaEnabled: isMfaEnabled(settings),
      oidcConfigured: isOidcConfigured(settings),
      passwordAvailable: passkeys.passwordLoginAllowed,
      passkeyMode: passkeys.effectiveMode,
      passkeyAvailable: passkeys.available,
      passwordLoginAllowed: passkeys.passwordLoginAllowed,
      passkeyLogin: session?.passkey === true,
      oidcAvailable: authMode !== "password" && isOidcAuthMode(authMode) && isOidcConfigured(settings),
      oidcLoginLabel: (settings.oidcLoginLabel || "Sign in with OIDC").trim() || "Sign in with OIDC",
      hasPassword: !!settings.password,
      usingDefaultPassword,
      displayName,
      loginMethod,
      authenticated: !!session,
      oidcName: oidcName || null,
      oidcEmail: oidcEmail || null,
      oidcLogin: !!session?.oidc,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({
      requireLogin: true,
      authMode: "password",
      mfaEnabled: false,
      oidcConfigured: false,
      passwordAvailable: false,
      passkeyMode: "off",
      passkeyAvailable: false,
      passwordLoginAllowed: false,
      passkeyLogin: false,
      oidcAvailable: false,
      oidcLoginLabel: "Sign in with OIDC",
      hasPassword: false,
      usingDefaultPassword: false,
      displayName: "Password user",
      loginMethod: "Password",
      authenticated: false,
      oidcName: null,
      oidcEmail: null,
      oidcLogin: false,
    }, { headers: { "Cache-Control": "no-store" } });
  }
}
