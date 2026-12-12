# F15e S2 · Staging Dynamic Scan & Live Checks Runbook

Execute ONLY against the **staging** environment after written go-ahead from the owner, using a throttled rate and a seeded test client. **Never run active scans against production.**

## 1. OWASP ZAP Passive Baseline (Staging Web Origin)

```bash
export STAGING_WEB="https://<staging-web-host>"
mkdir -p docs/security/raw

docker run --rm -v "$(pwd)/docs/security/raw:/zap/wrk:rw" -t ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t "$STAGING_WEB" -r zap-baseline.html -J zap-baseline.json -m 5
```

## 2. OWASP ZAP Authenticated Scan (Super Admin, Manager, Client)

1. Sign in on staging as each role (`super_admin`, `manager`, `client` of seeded test client) and read the emailed 6-digit code from the staging mailbox.
2. Copy the `__Host-sharkx_session` cookie value into a local env var (never commit or paste into logs).
3. Run a throttled scan with the cookie header:

```bash
docker run --rm -v "$(pwd)/docs/security/raw:/zap/wrk:rw" -t ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t "$STAGING_WEB/en/clients" \
  -z "-config replacer.full_list(0).description=auth \
      -config replacer.full_list(0).enabled=true \
      -config replacer.full_list(0).matchtype=REQ_HEADER \
      -config replacer.full_list(0).matchstr=Cookie \
      -config replacer.full_list(0).regex=false \
      -config replacer.full_list(0).replacement='__Host-sharkx_session=$SESSION_COOKIE'" \
  -r zap-auth-admin.html -J zap-auth-admin.json -m 5
```

Repeat for manager (`/en/clients`) and client (`/en/p/<test-project-id>/overview`).

## 3. TLS, Security Headers & Cookies (Staging and Production — Read-Only)

```bash
# TLS (TLS 1.2+ only, valid chain, HSTS includeSubDomains)
docker run --rm -ti drwetter/testssl.sh --fast --headers "$STAGING_WEB"

# Headers & Cache-Control on unauthenticated + authenticated routes
curl -sSI "$STAGING_WEB/en/login"
curl -sSI -H "Cookie: __Host-sharkx_session=$SESSION_COOKIE" "$STAGING_WEB/en/clients"
```

Expected headers:
- `Strict-Transport-Security`: includes `includeSubDomains`
- `Content-Security-Policy`: per-request nonce, `frame-ancestors 'none'`, no `unsafe-inline`/`unsafe-eval` for scripts
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer` on auth pages, `strict-origin-when-cross-origin` elsewhere
- `Permissions-Policy`: camera/microphone/geolocation disabled
- `Cache-Control: no-store` on authenticated responses
- Session cookie: `__Host-sharkx_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`

## 4. Exposure & Public API Boundary

```bash
# Must all be 404 (no leakage)
for path in "/.env" "/.git/HEAD" "/_next/static/chunks/main.js.map"; do
  echo -n "$path -> "; curl -s -o /dev/null -w "%{http_code}\n" "$STAGING_WEB$path"
done

# Health body must not contain commit or appEnv (R1-10)
curl -sS "$STAGING_WEB/api/health"
curl -sS "https://<staging-api-host>/health"

# API non-public route without x-internal-token must return 404 and no permissive CORS
curl -sSI -X OPTIONS -H "Origin: https://evil.example" "https://<staging-api-host>/me"
curl -sSI -X TRACE "$STAGING_WEB/"
```

## 5. Email DNS (SPF, DKIM, DMARC)

```bash
dig +short TXT <sending-domain>
dig +short TXT _dmarc.<sending-domain>
dig +short TXT resend._domainkey.<sending-domain>
```

Confirm invite and reset emails link only to `APP_URL`.
