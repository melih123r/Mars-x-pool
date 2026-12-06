# USB-free private phone pilot

SDK 1.3.2 uses the fixed `marsx-pilot-gateway` Supabase URL for registration and refresh. The private app passes its existing MARS-X session and install ID after explicit consent/Start. No provider account credential is bundled, entered by the user, or returned by the gateway. The gateway replaces the placeholder key server-side.

Only the configured Farmer operator may enroll. A locked singleton database row binds the first permitted user/install/device tuple; other devices are refused. The table stores only a refresh-token hash, never the token itself. Registration is limited to one attempt per minute; refresh to one per six seconds. Routes for payouts/wallet changes and other SDK calls are not proxied. Operator reset is intentionally not exposed.

Deployment: apply `supabase/repairs/usb-free-pilot.sql` once, then deploy `supabase/functions/marsx-pilot-gateway` with verify_jwt=false because it validates the custom MARS-X session through auth/me. Requires the existing database URL, PROXIES_SX_FARMER_API_KEY and operator ID/email secrets. Enable the singleton only after review. Rollback/kill switch: `UPDATE marsx_pool.usb_free_pilot SET enabled=false WHERE singleton=true;`. This stops new registration/refresh, not a relay token already issued; use Stop on the phone to terminate that connection.

The first-phone binding is based on the authenticated operator session and is not hardware attestation. Do not distribute this build or grant operator access to pilot users. Provider API key purpose and real provider responses must still be tested. No claim of production device-scoped authorization is made.

The SDK patch sends MARS-X credentials only to the exact gateway base URL, disables HTTP redirects, and persists a rotated refresh token. Stop clears the in-memory MARS-X authorization. Existing stop-race protection, 45-minute limit, no local listener and restricted public-IP tunnel policy are preserved. Without an operator test target this remains a presence-only pilot: no arbitrary traffic routing is enabled.

Validation: Node gateway tests cover key non-disclosure, authenticated operator-only access, consent, singleton binding, ownership of refresh credentials, rate limits, unsupported routes and disable switch. Existing 30-language static UI checks pass. These are not physical-phone, provider, or sustained refresh tests. Google certificate registration must match the generated APK; CI currently uses ephemeral signing when upload credentials are unavailable.
