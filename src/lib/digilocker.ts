import crypto from "crypto";

// DigiLocker (MeriPehchaan) OAuth 2.0 with PKCE — Requester Meri Pehchaan API Specification v2.4.
// Credentials: DIGILOCKER_CLIENT_ID / DIGILOCKER_CLIENT_SECRET (client "app.axqen").
// The redirect URI must be registered exactly in the DigiLocker Partner Portal.
const BASE = (process.env.DIGILOCKER_BASE_URL?.trim() || "https://digilocker.meripehchaan.gov.in").replace(/\/+$/, "");
const AUTHORIZE = `${BASE}/public/oauth2/1/authorize`;
const TOKEN     = `${BASE}/public/oauth2/1/token`;
const REVOKE    = `${BASE}/public/oauth2/1/revoke`;
const EAADHAAR  = `${BASE}/public/oauth2/3/xml/eaadhaar`;

export const DIGILOCKER_COOKIE = "axq_dl";
export const DIGILOCKER_COOKIE_PATH = "/api/seller/kyc/digilocker";

const clientId = () => process.env.DIGILOCKER_CLIENT_ID?.trim() ?? "";
const clientSecret = () => process.env.DIGILOCKER_CLIENT_SECRET?.trim() ?? "";

export function digilockerConfigured() {
  return Boolean(clientId() && clientSecret());
}

// Must match the Call Back URL registered on the DigiLocker auth partner character for character,
// so it is fixed rather than built from NEXTAUTH_URL (which may lack "www" or be a vercel.app host).
export function redirectUri() {
  return process.env.DIGILOCKER_REDIRECT_URI?.trim() || "https://www.axqen.app/api/seller/kyc/digilocker/callback";
}

const b64url = (buf: Buffer) => buf.toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const sign = (v: string) => b64url(crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "").update(v).digest());

export type DigilockerFlow = { state: string; verifier: string; userId: string; back: "onboarding" | "profile"; exp: number };

/** Starts a consent request: the DigiLocker URL plus a signed, short-lived cookie holding the PKCE verifier. */
export function startAuth(userId: string, back: DigilockerFlow["back"]) {
  const verifier = b64url(crypto.randomBytes(48)); // 64 chars from the unreserved set
  const state = b64url(crypto.randomBytes(24));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId(),
    redirect_uri: redirectUri(),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Shown on DigiLocker's consent screen (letters, numbers, spaces and underscores only).
    purpose: "Seller identity verification",
    service_name: "AXQEN Seller KYC",
  }).toString();
  const flow: DigilockerFlow = { state, verifier, userId, back, exp: Date.now() + 10 * 60 * 1000 };
  const payload = b64url(Buffer.from(JSON.stringify(flow)));
  return { url: url.toString(), cookie: `${payload}.${sign(payload)}` };
}

export function readFlowCookie(value: string | undefined): DigilockerFlow | null {
  if (!value) return null;
  const [payload, mac] = value.split(".");
  if (!payload || !mac) return null;
  const expected = sign(payload);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const flow = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString()) as DigilockerFlow;
    return flow.exp > Date.now() ? flow : null;
  } catch { return null; }
}

export type DigilockerToken = {
  access_token: string; digilockerid?: string; name?: string; dob?: string; gender?: string; eaadhaar?: string; mobile?: string;
};

export async function exchangeCode(code: string, verifier: string): Promise<DigilockerToken> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code, grant_type: "authorization_code", client_id: clientId(), client_secret: clientSecret(),
      redirect_uri: redirectUri(), code_verifier: verifier,
    }).toString(),
    cache: "no-store",
  });
  const d = (await res.json().catch(() => ({}))) as DigilockerToken & { error?: string; error_description?: string };
  if (!res.ok || !d.access_token) throw new Error(d.error_description || d.error || `DigiLocker token HTTP ${res.status}`);
  return d;
}

/**
 * e-Aadhaar XML for the account, checked against DigiLocker's HMAC header (SHA-256, client secret as key).
 * Returns only what AXQEN keeps: the last 4 Aadhaar digits and the name on Aadhaar. The XML is discarded.
 */
export async function fetchAadhaarSummary(accessToken: string): Promise<{ last4: string | null; name: string | null } | null> {
  const res = await fetch(EAADHAAR, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) return null;
  const body = Buffer.from(await res.arrayBuffer());
  const hmac = res.headers.get("hmac");
  if (hmac) {
    const mine = crypto.createHmac("sha256", clientSecret()).update(body).digest("base64");
    if (mine.length !== hmac.length || !crypto.timingSafeEqual(Buffer.from(mine), Buffer.from(hmac))) {
      throw new Error("DigiLocker e-Aadhaar integrity check failed");
    }
  }
  const xml = body.toString("utf8");
  const attr = (tag: string, name: string) => xml.match(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`, "i"))?.[1] ?? null;
  const uid = attr("UidData", "uid");
  const digits = uid?.replace(/\D/g, "") ?? "";
  return { last4: digits.length >= 4 ? digits.slice(-4) : null, name: attr("Poi", "name") };
}

/** Ends AXQEN's access right after the check: nothing further is read from the seller's DigiLocker. */
export async function revokeToken(accessToken: string) {
  await fetch(REVOKE, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ token: accessToken, token_type_hint: "access_token" }).toString(),
    cache: "no-store",
  }).catch(() => {});
}

/** Loose name comparison for the admin: same words, ignoring case, dots and order. */
export function namesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length > 1).sort().join(" ");
  if (!a || !b) return false;
  const x = words(a), y = words(b);
  return !!x && (x === y || x.includes(y) || y.includes(x));
}
