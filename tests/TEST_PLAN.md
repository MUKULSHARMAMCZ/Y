# Project y Automated Test Suite Architecture

This directory contains Project y's automated verification suites across unit, integration, security, business-logic, ghost/orphan state, and performance testing.

## Test Layers

1. **Unit Tests (`tests/unit/security-and-policy.test.ts`)**
   - Runner: `npx --yes tsx --test tests/unit/security-and-policy.test.ts`
   - Covers:
     - E.164 phone normalization & masking
     - HMAC domain separation & opaque token generation
     - 6-digit OTP generation, scrypt hashing, and constant-time comparison
     - 16-word (128-bit) recovery phrase wordlist uniqueness, normalization, format validation, and scrypt verification
     - Recursive audit metadata secret redaction
     - Open-redirect protection
     - Magic-byte media validation (JPEG/PNG/GIF/WebP/MP4/WebM), SVG XSS rejection, HTML/script spoofing rejection, MIME mismatch blocking, 5 MB image cap, path traversal sanitization
     - Sliding-window rate limiter enforcement and reset
     - Open-expression policy charter, narrow prohibited categories, RBAC moderation hierarchy, account status enforcement, hashtag/mention parsing, username validation, SSRF-safe public URL extractor

2. **Live API Integration, Security, Business Logic, Ghost State & Performance Tests (`tests/integration/api-security-logic-ghost.test.ts`)**
   - Runner: `npx --yes tsx --test tests/integration/api-security-logic-ghost.test.ts` (requires dev server on `http://127.0.0.1:3000`)
   - Covers:
     - Security response headers (CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`)
     - Chronological feed order, private phone non-disclosure, unauthenticated `401` boundaries
     - Phone-first OTP validation, duplicate phone rejection, ordinary user `403` on `/api/moderation`
     - CSRF double-submit & Origin enforcement (`403` without/wrong token or cross-site origin)
     - SVG XSS & MIME-spoofed PNG upload blocking vs valid PNG upload
     - Stored XSS safety, SQLi payload safety on search & profile routes, IDOR (`403`) on edit/delete
     - Business logic invariants: self-follow rejection, like toggle counter reconciliation, block auto-clearing follows, reporting with redacted snapshot, post-deletion interaction blocking, JSON data export privacy, permanent account deletion cleanup
     - Full Desktop QR Login lifecycle: challenge creation, mobile inspect, reject flow, approve flow, Login-CSRF (`projecty_qr_secret`) enforcement, single-use replay rejection (`CONSUMED`), desktop privilege restriction (`403` on QR approval & recovery rotation), instant remote revocation
     - Account Recovery Transfer: invalid phrase rejection (`401`), concurrent `Promise.all` race-condition atomicity (strictly one `200` and one `401`), instant old-device revocation, old-phrase invalidation, `SECURITY_RECOVERY` notification, `429` rate-limit verification
     - Live Ghost/Orphan Database Integrity Scan (0 active sessions for deleted users/revoked devices, 0 unhidden posts by deleted users, 0 like/repost counter mismatches, 0 orphan replies)
     - 10-request concurrent feed + search latency check

3. **Real Browser E2E, Responsive (320px–1920px), Accessibility & Visual Audit**
   - Executed directly via Playwright CLI (`playwright-cli`) against `http://localhost:3000` with console error, network failure, viewport overflow, and desktop/mobile visual capture verification.

## Child Safety & Nudity Enforcement

3. **Unit (`tests/unit/child-safety.test.ts`)**
   - Runner: `npx --yes tsx --test tests/unit/child-safety.test.ts`
   - Covers: fail-closed scanner setup in production, dev test-hash scanners, mandatory evidence key, AES-256-GCM evidence round-trip and tamper detection, private storage path containment, role-based case media visibility.

4. **Integration (`tests/integration/child-safety.test.ts`)**
   - Start the dev server with the fixture hashes printed by `npx tsx tests/integration/safety-fixtures.ts` added to its environment. The test skips itself when they are missing.
   - Set `PGLITE_DATA_DIR` to a separate directory for the test process, so it does not take over the dev database.
   - Covers: nudity hold (422), private serving of unattached media, public serving after attach, CSAM report auto-hide and media withdrawal, safety queue closed to ordinary users, suspected-CSAM account restriction, known-hash permanent ban with session revocation, phone-number ban on re-registration, and blocking of the same file for every account.
   - All fixtures are harmless synthetic bytes. Never use real abusive or explicit material for testing.
