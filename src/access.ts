import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "./types.ts";

let accessKeys: ReturnType<typeof createRemoteJWKSet> | undefined;
let cachedIssuer: string | undefined;

export async function isAccessAuthorized(request: Request, env: Env): Promise<boolean> {
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim();
  const audience = env.CF_ACCESS_AUDIENCE?.trim();
  if (!assertion || !audience || !teamDomain ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/?$/i.test(teamDomain)) {
    return false;
  }

  const issuer = new URL(teamDomain).origin;
  if (!accessKeys || cachedIssuer !== issuer) {
    // Access の公開鍵はローテーションされるため、jose のリモート鍵セットを使う。
    accessKeys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer), {
      timeoutDuration: 5000,
    });
    cachedIssuer = issuer;
  }

  try {
    await jwtVerify(assertion, accessKeys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat"],
    });
    return true;
  } catch {
    return false;
  }
}
