import test from 'node:test';
import assert from 'node:assert/strict';

test('unsupported device scoping never distributes account credentials', async () => {
  const originalDeno = globalThis.Deno;
  const originalFetch = globalThis.fetch;
  let handler;
  globalThis.Deno = { serve: (value) => { handler = value; } };
  try {
    await import('../supabase/functions/marsx-peer-device-enroll/index.ts');
    const request = (authenticated = true) => new Request('https://example.test/enroll', {
      method: 'POST',
      headers: authenticated ? {
        authorization: 'Bearer ' + 'x'.repeat(48),
        'x-install-id': 'node-' + 'a'.repeat(32),
      } : {},
      body: JSON.stringify({ consent: true, proxies_notice: true, action: 'provision_for_explicit_start' }),
    });
    globalThis.fetch = async () => { throw new Error('unauthenticated requests must not fetch'); };
    assert.equal((await handler(request(false))).status, 401);
    globalThis.fetch = async () => Response.json({ error: 'user_session_invalid' }, {status: 401});
    assert.equal((await handler(request())).status, 401);
    globalThis.fetch = async () => Response.json({ error: 'service_unavailable' }, {status: 503});
    assert.equal((await handler(request())).status, 503);
    globalThis.fetch = async () => Response.json({ok: true, user: {user_id: 'usr_' + 'b'.repeat(32)}});
    const response = await handler(request());
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error, 'provider_device_scoping_unsupported');
    assert.equal(body.sharing_started, false);
    assert.equal(body.sdk_device_key, undefined);
    assert.equal(body.scope, 'private_phone_pilot_only');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno === undefined) delete globalThis.Deno;
    else globalThis.Deno = originalDeno;
  }
});
