# Security Scan Summary (F15e)

- **Generated:** 2026-12-10T17:19:56.276Z
- **Docker daemon:** not running (external container scanners skipped)
- **Blocking failures:** 0

| Check | Status | Blocking | Details |
|---|---|---|---|
| pnpm audit --prod (api) | PASS | yes | 0 critical/high (moderate=0, low=0) |
| pnpm audit --prod (web) | PASS | yes | 0 critical/high (moderate=0, low=0) |
| pnpm outdated (api) | INFO | no | 0 outdated package(s) |
| pnpm outdated (web) | INFO | no | 0 outdated package(s) |
| Lint-level security grep | PASS | yes | 0 hits across api/src, web/src, scripts/ |
| Built-in secret pattern scan | PASS | yes | 0 hits |
| gitleaks (git history + files) | SKIP | no | neither gitleaks nor running Docker daemon available locally |
| trivy fs (vuln, secret, license) | SKIP | no | neither trivy nor running Docker daemon available locally |
| trivy config (api/docker-compose.yml) | SKIP | no | neither trivy nor running Docker daemon available locally |
| trivy image (postgres:18.7-alpine) | SKIP | no | neither trivy nor running Docker daemon available locally |
| semgrep SAST | SKIP | no | neither semgrep nor running Docker daemon available locally |
| actionlint (.github/workflows) | SKIP | no | neither actionlint nor running Docker daemon available locally |
