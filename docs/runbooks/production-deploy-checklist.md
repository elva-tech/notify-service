# Production deploy checklist

| | |
|---|---|
| **Purpose** | Release verification for ELVA Notify API + frontend (AWS / EC2). |
| **Intended audience** | DevOps, platform engineers. |
| **Last updated** | 2026-12-30 |
| **Related** | [Business onboarding](./business-onboarding.md) · [Integrator portal & brand admin](./integrator-portal-and-brand-admin.md) |

---

## Pre-deploy (CI / build)

- [ ] `cd backend && npm test` — all tests pass
- [ ] `cd frontend && npm run build` — Next.js production build succeeds
- [ ] No secrets in git (`backend/.env`, `frontend/.env.local` stay local)
- [ ] `OPS_ADMIN_TOKEN`, peppers, and provider API keys come from AWS secrets / parameter store, not the repo

---

## Backend (API host, e.g. `api.notify.elvatech.in`)

### Environment

| Variable | Production value / notes |
|----------|---------------------------|
| `NODE_ENV` | `production` |
| `PLATFORM_PUBLIC_URL` | `https://notify.elvatech.in` (email links to portal, docs, approvals) |
| `NEXT_PUBLIC_*` | **Not** on API — frontend only |
| `OPS_ADMIN_TOKEN` | Strong random secret |
| `MONGODB_URI` | Required for approvals, renew, purge (Mongo), credential lifecycle |
| `MONGODB_DATABASE` | Match existing prod DB name |
| `CREDENTIAL_SOURCE` | Typically `hybrid` |
| `BRAND_SOURCE` | Typically `json` (registry file on disk) |
| `API_SECRET_PEPPER` / `RECIPIENT_HASH_PEPPER` | **Must match** existing prod — do not rotate casually |
| `EMAIL_PROVIDER_ORDER` + provider keys | Portal sign-in, renew, onboarding mail |
| `CREDENTIAL_RENEWAL_ADMIN_EMAIL` | Ops inbox for renew events (no plaintext keys in mail) |
| `TRUST_PROXY` | `1` or `true` behind ALB/nginx (default **on** when `NODE_ENV=production`) |
| `REDIS_*` / `REDIS_URL` | **DevOps** — required for OTP SMS cooldowns; **strongly recommended** for integrator portal sessions across restarts and multiple instances |

### Process

1. Deploy code; install dependencies; `npm run db:indexes` once if indexes are not ensured on startup.
2. Restart API process (`pm2 restart`, etc.).
3. `curl -s https://api.notify.elvatech.in/health` — `mongodb.connected` as expected.

### Writable paths on EC2

Approvals, amendments, purge, and status changes **write** tenant JSON:

- `backend/config/tenants/brand-registry.json`
- `backend/config/tenants/brand-requests.json`

Ensure the API user can read/write these files and they persist across deploys (not wiped by immutable image-only deploys unless you sync from git + ops edits).

### CORS

API allows browser calls from the docs portal with headers:

`Content-Type`, `X-Ops-Admin-Token`, `X-Portal-Session`, `Authorization`

---

## Frontend (`notify.elvatech.in`)

| Variable | Value |
|----------|--------|
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.notify.elvatech.in` |

Build: `npm run build` → `npm start` or standalone image per `frontend/README.md`.

New routes in this release:

- `/onboard/portal` — integrator self-service
- `/platform/approvals` — brand lifecycle, renew, legacy import (existing path, expanded UI)

---

## Post-deploy smoke tests

| Test | How |
|------|-----|
| Health | `GET /health` |
| Catalog | `GET /integrations/catalog` |
| Ops session | `GET /integrations/admin/session` with `X-Ops-Admin-Token` |
| Approvals UI | Open `/platform/approvals`, token accepted |
| Portal sign-in | `/onboard/portal` → send code (rate-limited 5/min per IP) |
| CORS | Portal login → `me/requests` returns 200 with session header |

---

## Legacy brands (eNandi, CMS) — contact email & renew

After deploy, **merge** (do not blindly overwrite prod JSON with dev copies):

1. In prod `brand-registry.json`, set `contactEmail` on each legacy brand when ops needs renew/portal mail to reach a specific inbox.
2. In Approvals: **Enable renew (import to Mongo)** if credentials were env-only, then **Renew API Key**.
3. Renew email uses Mongo `accessRequests.requester.email`, else registry `contactEmail`.

See [Integrator portal & brand admin](./integrator-portal-and-brand-admin.md).

---

## Tenant removal (destructive)

- **Preview:** `GET /integrations/admin/brands/:brandId/purge-preview` or `GET /ops/tenants/:brandId/purge-preview`
- **Execute:** `POST .../purge` with ops token

Also available from Approvals UI (**Delete brand completely**). Removes JSON entries + Mongo tenant data (+ optional message history). Use only with ops approval.

Helper scripts (run on API host or with `API_BASE_URL` + token):

- `backend/scripts/delete-tenant.cjs <brandId>`
- `backend/scripts/purge-brands-by-pattern.cjs <pattern>`

---

## Do not deploy as live config

- `backend/config/tenants/*.production-upload.json` — point-in-time snapshots for manual diff only; may contain stale test brands.

---

## Rollback

1. Redeploy previous API + frontend artifacts.
2. Restore `brand-registry.json` / `brand-requests.json` from backup if a bad approve/purge ran.
3. Mongo changes from purge are not automatic rollback — restore from backup if needed.