/**
 * Authenticated enrollment status. Automatic credential delivery is disabled:
 * Proxies.sx confirmed that SDK v1.3.2 keys are account-level, not per-device.
 * Private phone keys must be provisioned locally by the operator.
 */
const AUTH_ME =
  "https://gcqcxiqhuzfudlfosqlp.supabase.co/functions/v1/marsx-pool-api/auth/me";
const RET = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
function answer(status: number, state: string, error?: string,
  extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ schema_version: 1, status: state,
    ...(error ? { error } : {}), ...extra }), { status, headers: RET });
}
const installPattern = /^node-[0-9a-f]{32}$/i;
const userPattern = /^usr_[0-9a-f]{32}$/i;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ schema_version: 1,
      status: "error", error: "method_not_allowed" }), {
      status: 405, headers: { ...RET, allow: "POST" },
    });
  }
  const token = req.headers.get("authorization") ?? "";
  const installId = req.headers.get("x-install-id") ?? "";
  if (!/^Bearer [A-Za-z0-9_-]{24,512}$/.test(token)
      || !installPattern.test(installId)) {
    return answer(401, "unauthorized", "marsx_login_required");
  }
  let body: Record<string, unknown>;
  try {
    if (Number(req.headers.get("content-length") ?? "0") > 2048) {
      return answer(413, "error", "request_too_large");
    }
    const input = await req.text();
    if (input.length > 2048) return answer(413, "error", "request_too_large");
    body = JSON.parse(input);
    if (!body || body.consent !== true || body.proxies_notice !== true
        || body.action !== "provision_for_explicit_start") {
      return answer(403, "consent_required", "explicit_consent_required");
    }
  } catch {
    return answer(400, "error", "invalid_request");
  }

  try {
    const authenticated = await fetch(AUTH_ME, {
      method: "GET",
      redirect: "error",
      headers: { "Authorization": token, "X-Install-Id": installId,
        "Accept": "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (authenticated.status === 401 || authenticated.status === 403) {
      return answer(401, "unauthorized", "marsx_login_required");
    }
    if (!authenticated.ok) return answer(503, "unavailable", "identity_server_unavailable");
    const raw = await authenticated.text();
    if (raw.length > 8192) return answer(503, "unavailable", "invalid_identity_response");
    const profile = JSON.parse(raw);
    const userId = profile?.user?.user_id;
    if (profile?.ok !== true || typeof userId !== "string" ||
        !userPattern.test(userId)) return answer(401, "unauthorized", "marsx_login_required");
    // Provider confirmed on 2026-12-05 that every SDK key is account-level.
    // SDK 1.3.2 cannot consume backend-issued device credentials. Never return
    // an account key under a misleading single_device label.
    return answer(503, "unsupported", "provider_device_scoping_unsupported", {
      sharing_started: false,
      scope: "private_phone_pilot_only",
    });
  } catch {
    return answer(503, "unavailable", "provisioning_unavailable");
  }
});

