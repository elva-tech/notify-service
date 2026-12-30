# Integrator portal & brand admin

| | |
|---|---|
| **Purpose** | Self-service for integrators and ops lifecycle controls added Dec 2026. |
| **Intended audience** | Ops, integrators, platform engineers. |
| **Last updated** | 2026-12-30 |
| **Related** | [Business onboarding](./business-onboarding.md) · [Production deploy checklist](./production-deploy-checklist.md) |

---

## Integrator portal (developers)

**URL:** `/onboard/portal` on the public frontend (`notify.elvatech.in`).

**Flow:**

1. Integrator enters the **work email** used on onboarding requests (or registry `contactEmail` for legacy-only brands).
2. `POST /integrations/portal/send-code` — 6-digit email OTP (10 min TTL).
3. `POST /integrations/portal/verify-code` — returns session token; frontend stores it in `sessionStorage`.
4. Authenticated calls send header **`X-Portal-Session: <token>`** (also supported: `Authorization: Bearer <token>`).

**Capabilities when signed in:**

| Action | API |
|--------|-----|
| List my requests | `GET /integrations/portal/me/requests` |
| List approved brands | `GET /integrations/portal/me/brands` |
| Template catalog | `GET /integrations/portal/catalog` |
| Request template amendment | `POST /integrations/portal/amendments` → ops approves in `/platform/approvals` |
| Sign out | `POST /integrations/portal/logout` |

Amendments create `requestKind: 'amendment'` rows; approval updates `brand-registry.json` and credential scopes.

**Rate limiting:** `send-code` and `verify-code` are limited to **5 requests per minute per client IP** (separate from OTP API limits).

**Sessions:** OTP and session tokens are stored in **Redis** when available; in-memory fallback is suitable for single-node dev only. **DevOps** configures `REDIS_URL` in production.

**CORS:** Browser calls require `X-Portal-Session` in `Access-Control-Allow-Headers` on the API.

---

## Ops — brand admin (Approvals UI)

**URL:** `/platform/approvals` with `OPS_ADMIN_TOKEN`.

### Active / suspended

- `POST /integrations/admin/brands/:brandId/status` with `{ "status": "active" | "suspended" }`
- Suspended brands fail API auth with `brand_suspended`.

### Credential renew

- `GET /integrations/admin/applications` — lists apps with renew eligibility
- `POST /integrations/admin/credentials/:appId/renew` — rotates API key; emails integrator (never logs plaintext key to ops alert mail)

Recipient resolution order:

1. Mongo `accessRequests` linked from credential (`accessRequestId`)
2. Registry **`contactEmail`** on the brand
3. Fallback requester fields from synthetic registry-backed requests

Set `contactEmail` in `brand-registry.json` for legacy brands (e.g. eNandi, CMS) when the original requester inbox is unknown.

### Legacy env credentials → Mongo (renew)

For brands provisioned only via `APP_CREDENTIALS_JSON` / env:

1. Approvals card → **Enable renew (import to Mongo)**
2. `POST /integrations/admin/brands/:brandId/import-legacy` — same `appId`, hashed key in Mongo, `accessRequest` stub

Then **Renew API Key** works like net-new approvals.

### Full brand delete

- UI: **Delete brand completely…** (confirmation)
- API: `GET|POST /integrations/admin/brands/:brandId/purge-preview|purge`
- Alternate: `GET|POST /ops/tenants/:brandId/purge-preview|purge`

Removes brand from `brand-requests.json` + `brand-registry.json`, Mongo credentials/applications/access requests, and optionally message history.

---

## Registry field: `contactEmail`

Optional valid email on each brand in `brand-registry.json`:

```json
"enandi": {
  "brandName": "eNandi",
  "contactEmail": "integrator@example.com",
  ...
}
```

Used for:

- Displayed requester on synthetic approved cards (`req_registry_<brandId>`)
- Portal history when no `brand-requests.json` row exists for that brand
- Renew email fallback

Validated at registry load (must be a valid address when present).

**Code:** `backend/src/services/brandContact.service.js`

---

## Maintenance scripts

Run from `backend/` on the API host (with `.env` / prod URI):

| Script | Purpose |
|--------|---------|
| `node scripts/delete-tenant.cjs <brandId>` | Purge one tenant (JSON + Mongo) |
| `node scripts/purge-brands-by-pattern.cjs <term>` | Purge brands matching id/name pattern |
| `node scripts/on-host-remove-brands.cjs` | Host-side JSON cleanup helper |

---

## API summary (ops auth unless noted)

| Method | Path | Auth |
|--------|------|------|
| POST | `/integrations/portal/send-code` | Public (rate limited) |
| POST | `/integrations/portal/verify-code` | Public (rate limited) |
| GET | `/integrations/portal/catalog` | Public |
| GET | `/integrations/portal/me/requests` | Portal session |
| GET | `/integrations/portal/me/brands` | Portal session |
| POST | `/integrations/portal/amendments` | Portal session |
| POST | `/integrations/admin/brands/:brandId/status` | Ops |
| POST | `/integrations/admin/brands/:brandId/import-legacy` | Ops |
| GET/POST | `/integrations/admin/brands/:brandId/purge-preview` / `purge` | Ops |
| POST | `/integrations/admin/credentials/:appId/renew` | Ops |