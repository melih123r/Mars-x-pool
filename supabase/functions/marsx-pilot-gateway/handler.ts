// Single operator / single installation pilot. Never returns an account key.
const AUTH = 'https://gcqcxiqhuzfudlfosqlp.supabase.co/functions/v1/marsx-pool-api/auth/me';
const UPSTREAM = 'https://api.proxies.sx/v1';
const headers = {'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'};
const reply = (status: number, error: string) => new Response(JSON.stringify({error}), {status, headers});
export function gateway(env: (key: string) => string | undefined, store: any, transport = fetch) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return reply(405, 'method_not_allowed');
    const path = new URL(req.url).pathname;
    const register = path.endsWith('/marsx-pilot-gateway/peer/register');
    const refresh = path.match(/\/marsx-pilot-gateway\/peer\/token\/(psx_[a-f0-9]{1,16})\/refresh$/);
    if (!register && !refresh) return reply(404, 'unsupported_pilot_operation');
    const token = req.headers.get('authorization') || '';
    const install = req.headers.get('x-install-id') || '';
    if (!/^Bearer [A-Za-z0-9_-]{24,512}$/.test(token) || !/^node-[a-f0-9]{32}$/i.test(install)) return reply(401, 'marsx_login_required');
    if (req.headers.get('x-marsx-consent') !== 'explicit-start-v1') return reply(403, 'explicit_consent_required');
    let body;
    try {
      const raw = await req.text();
      if (raw.length > 4096) return reply(413, 'request_too_large');
      body = JSON.parse(raw);
      if (!body || Array.isArray(body) || typeof body !== 'object') return reply(400, 'invalid_request');
    } catch { return reply(400, 'invalid_request'); }
    const device = register ? body.deviceId : refresh![1];
    if (typeof device !== 'string' || !/^psx_[a-f0-9]{1,16}$/.test(device)) return reply(400, 'invalid_device');
    if (!register && (typeof body.refreshToken !== 'string' || body.refreshToken.length < 24 || body.refreshToken.length > 2048)) return reply(400, 'invalid_refresh');
    const operator = env('MARSX_FARMER_OPERATOR_USER_ID') || '';
    const email = (env('MARSX_FARMER_OPERATOR_EMAIL') || '').trim().toLowerCase();
    const key = env('PROXIES_SX_FARMER_API_KEY') || '';
    if ((!operator && !email) || !key) return reply(503, 'operator_not_configured');
    try {
      const auth = await transport(AUTH, {headers:{authorization:token,'x-install-id':install},redirect:'error',signal:AbortSignal.timeout(10000)});
      if (auth.status === 401 || auth.status === 403) return reply(401,'marsx_login_required');
      if (!auth.ok) return reply(503,'authentication_service_unavailable');
      const identity = await auth.json();
      const user = identity?.user?.user_id;
      if (identity?.ok !== true || typeof user !== 'string' || !/^usr_[a-f0-9]{32}$/i.test(user)) return reply(401,'marsx_login_required');
      if ((operator && user !== operator) || (email && identity?.user?.email?.toLowerCase() !== email)) return reply(403,'operator_only');
      return await store.lock(async (state: any, save: any) => {
        if (!state?.enabled) return reply(503,'pilot_not_enabled');
        if (state.user_id && (state.user_id !== user || state.install_id !== install || state.device_id !== device)) return reply(403,'pilot_phone_already_bound');
        const now = Date.now();
        if (now - Number(state.last_request_ms || 0) < (register ? 60000 : 6000)) return reply(429,'pilot_rate_limit');
        const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('');
        if (!register && (!state.refresh_hash || await hash(body.refreshToken) !== state.refresh_hash)) return reply(403,'refresh_not_owned');
        // Commit the binding even on an upstream error; failures cannot enroll another phone.
        Object.assign(state,{user_id:user,install_id:install,device_id:device,last_request_ms:now});
        await save(state);
        let payload: Record<string,unknown>;
        if (register) {
          payload = {deviceId:device,sdkVersion:'1.3.2',apiKey:key,userId:user};
          for (const field of ['model','osVersion','appVersion','country','carrier']) {
            if (typeof body[field] === 'string' && body[field].length <= 128) payload[field] = body[field];
          }
        } else payload = {refreshToken:body.refreshToken};
        let upstream;
        try {
          upstream = await transport(UPSTREAM + (register ? '/peer/register' : '/peer/token/' + device + '/refresh'), {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(10000)});
        } catch { return reply(502,'provider_unavailable'); }
        if (!upstream.ok) {
          if (!register && upstream.status === 401) return reply(401,'device_refresh_expired');
          return reply(upstream.status === 429 ? 429 : 502,'provider_rejected_request');
        }
        let result;
        try { const raw = await upstream.text(); if (raw.length > 16384) throw Error(); result = JSON.parse(raw); } catch { return reply(502,'invalid_provider_response'); }
        if (typeof result.token !== 'string' || result.token.length < 24 || result.token.length > 8192 || result.token === key) return reply(502,'invalid_provider_response');
        if (register && result.device?.deviceId !== device) return reply(502,'device_binding_mismatch');
        const nextRefresh = result.refreshToken ?? (register ? null : body.refreshToken);
        if (typeof nextRefresh !== 'string' || nextRefresh.length < 24 || nextRefresh.length > 2048 || nextRefresh === key) return reply(502,'invalid_provider_response');
        state.refresh_hash = await hash(nextRefresh);
        await save(state);
        // Narrow response; never pass through arbitrary provider fields or credentials.
        const response: Record<string,unknown> = {token:result.token,refreshToken:nextRefresh,expiresIn:'1h'};
        if (register) response.device = {deviceId:device};
        // Use the SDK's default relay. Do not trust a provider-controlled redirect here.
        return new Response(JSON.stringify(response),{status:register?201:200,headers});
      });
    } catch { return reply(503,'pilot_service_unavailable'); }
  };
}
