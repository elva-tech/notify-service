import { API_BASE_URL } from './config';

export interface IntegrationCatalogTemplate {
  templateKey: string;
  purpose: string;
}

export interface IntegrationCatalog {
  businessModule: string;
  otp: IntegrationCatalogTemplate[];
  notify: IntegrationCatalogTemplate[];
  email: IntegrationCatalogTemplate[];
}

export interface BrandRequestPublic {
  id: string;
  requestKind?: 'onboarding' | 'amendment';
  status: 'pending' | 'approved' | 'rejected';
  brandId: string;
  brandName: string;
  businessModule: string;
  templates: { otp: string[]; notify: string[]; email: string[] };
  submittedAt: string;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
}

export interface BrandRequestAdmin extends BrandRequestPublic {
  submittedBy: {
    name: string;
    email: string;
    team: string;
    notes: string | null;
  };
  otpPolicy: {
    templateKey: string;
    dltEnabled: boolean;
    legacyRouteEnabled: boolean;
  };
  reviewedBy: string | null;
  notes: string | null;
  source?: 'request' | 'registry_seed';
}

const OPS_TOKEN_KEY = 'elva-ops-admin-token';

export function getOpsAdminToken(): string {
  if (typeof window === 'undefined') return '';
  return sessionStorage.getItem(OPS_TOKEN_KEY) ?? '';
}

export function setOpsAdminToken(token: string) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(OPS_TOKEN_KEY, token.trim());
}

export function clearOpsAdminToken() {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(OPS_TOKEN_KEY);
}

async function fetchIntegrationJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });

  const body = (await res.json()) as T & { success?: boolean; message?: string };
  if (!res.ok) {
    const message = typeof body?.message === 'string' ? body.message : `HTTP ${res.status}`;
    throw new Error(message);
  }

  return body;
}

export async function fetchIntegrationCatalog(): Promise<IntegrationCatalog> {
  const data = await fetchIntegrationJson<{ catalog: IntegrationCatalog }>('/integrations/catalog');
  return data.catalog;
}

export async function submitIntegrationRequest(payload: {
  name: string;
  email: string;
  team: string;
  brandId: string;
  brandName: string;
  notes?: string;
  templates: { otp: string[]; notify: string[]; email: string[] };
}): Promise<{ request: BrandRequestPublic; statusUrl: string }> {
  const data = await fetchIntegrationJson<{ request: BrandRequestPublic; statusUrl: string }>(
    '/integrations/requests',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return { request: data.request, statusUrl: data.statusUrl };
}

export async function fetchIntegrationRequestStatus(requestId: string): Promise<BrandRequestPublic> {
  const data = await fetchIntegrationJson<{ request: BrandRequestPublic }>(
    `/integrations/requests/${encodeURIComponent(requestId)}`,
  );
  return data.request;
}

function adminHeaders(token: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Ops-Admin-Token': token,
  };
}

export { adminHeaders };

export async function verifyOpsAdminToken(token: string): Promise<boolean> {
  const res = await fetch(`${API_BASE_URL}/integrations/admin/session`, {
    headers: adminHeaders(token),
    cache: 'no-store',
  });

  if (res.status === 401 || res.status === 403) {
    return false;
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    const message = typeof body?.message === 'string' ? body.message : `HTTP ${res.status}`;
    throw new Error(message);
  }

  const data = (await res.json()) as { authenticated?: boolean };
  return data.authenticated === true;
}

export async function fetchAdminIntegrationRequests(
  token: string,
  status?: string,
): Promise<BrandRequestAdmin[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await fetchIntegrationJson<{ requests: BrandRequestAdmin[] }>(
    `/integrations/admin/requests${query}`,
    { headers: adminHeaders(token) },
  );
  return data.requests;
}

export async function approveIntegrationRequest(
  token: string,
  requestId: string,
  body: { reviewedBy?: string; brandName?: string } = {},
): Promise<{ request: BrandRequestAdmin; oneTimeCredential: OneTimeCredential | null }> {
  const data = await fetchIntegrationJson<{
    request: BrandRequestAdmin;
    oneTimeCredential?: OneTimeCredential | null;
  }>(
    `/integrations/admin/requests/${encodeURIComponent(requestId)}/approve`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(body),
    },
  );
  return {
    request: data.request,
    oneTimeCredential: data.oneTimeCredential ?? null,
  };
}

export interface OneTimeCredential {
  appId: string;
  apiKey: string;
  secretPrefix?: string;
  warning?: string;
}

export async function rejectIntegrationRequest(
  token: string,
  requestId: string,
  body: { reason: string; reviewedBy?: string },
): Promise<BrandRequestAdmin> {
  const data = await fetchIntegrationJson<{ request: BrandRequestAdmin }>(
    `/integrations/admin/requests/${encodeURIComponent(requestId)}/reject`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(body),
    },
  );
  return data.request;
}

export interface AdminCredentialSummary {
  credentialId: string;
  appId: string;
  secretPrefix: string;
  applicationId: string;
  brandId: string;
  accessRequestId: string | null;
  scopes: string[];
  status: string;
  legacyEnvCredential?: boolean;
  canImportToMongo?: boolean;
  createdAt: string | null;
  activatedAt: string | null;
  lastUsedAt: string | null;
  renewedAt: string | null;
  renewedBy: string | null;
}

export interface AdminApplicationSummary {
  applicationId: string;
  brandId: string;
  name: string;
  description: string | null;
  environment: string;
  status: string;
  accessRequestId: string | null;
  createdAt: string | null;
  credentials: AdminCredentialSummary[];
}

export interface AdminApplicationsByBrand {
  brandId: string;
  applications: AdminApplicationSummary[];
}

export async function fetchAdminApplications(
  token: string,
  brandId?: string,
): Promise<{ brands: AdminApplicationsByBrand[]; applications: AdminApplicationSummary[] }> {
  const qs = brandId ? `?brandId=${encodeURIComponent(brandId)}` : '';
  return fetchIntegrationJson(`/integrations/admin/applications${qs}`, {
    headers: adminHeaders(token),
  });
}

export interface BrandAdminSummary {
  brandId: string;
  brandName: string;
  status: 'active' | 'suspended' | 'pending';
  templates: { otp: string[]; notify: string[]; email: string[] };
  approvedAt: string | null;
}

export async function fetchAdminBrandSummary(
  token: string,
  brandId: string,
): Promise<BrandAdminSummary> {
  const data = await fetchIntegrationJson<{ brand: BrandAdminSummary }>(
    `/integrations/admin/brands/${encodeURIComponent(brandId)}`,
    { headers: adminHeaders(token) },
  );
  return data.brand;
}

export async function setAdminBrandStatus(
  token: string,
  brandId: string,
  body: { status: 'active' | 'suspended'; actor?: string },
): Promise<BrandAdminSummary> {
  const data = await fetchIntegrationJson<{ brand: BrandAdminSummary }>(
    `/integrations/admin/brands/${encodeURIComponent(brandId)}/status`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(body),
    },
  );
  return data.brand;
}

export async function importLegacyBrandToMongo(
  token: string,
  brandId: string,
  body: { actor?: string } = {},
): Promise<{ message: string; result: { appId: string; alreadyImported: boolean } }> {
  return fetchIntegrationJson(`/integrations/admin/brands/${encodeURIComponent(brandId)}/import-legacy`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(body),
  });
}

export async function purgeAdminBrand(
  token: string,
  brandId: string,
  body: { preserveHistory?: boolean; actor?: string } = {},
): Promise<{ result: unknown }> {
  return fetchIntegrationJson(`/integrations/admin/brands/${encodeURIComponent(brandId)}/purge`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(body),
  });
}

const PORTAL_SESSION_KEY = 'elva-portal-session';
const PORTAL_EMAIL_KEY = 'elva-portal-email';

export function getPortalSessionToken(): string {
  if (typeof window === 'undefined') return '';
  return sessionStorage.getItem(PORTAL_SESSION_KEY) ?? '';
}

export function setPortalSessionToken(token: string) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(PORTAL_SESSION_KEY, token.trim());
}

export function getPortalEmail(): string {
  if (typeof window === 'undefined') return '';
  return sessionStorage.getItem(PORTAL_EMAIL_KEY) ?? '';
}

export function setPortalEmail(email: string) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(PORTAL_EMAIL_KEY, email.trim());
}

export function clearPortalSessionToken() {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(PORTAL_SESSION_KEY);
  sessionStorage.removeItem(PORTAL_EMAIL_KEY);
}

function portalHeaders(): HeadersInit {
  const token = getPortalSessionToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'X-Portal-Session': token } : {}),
  };
}

export async function sendPortalLoginCode(email: string): Promise<void> {
  await fetchIntegrationJson('/integrations/portal/send-code', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function verifyPortalLoginCode(
  email: string,
  code: string,
): Promise<{ token: string; email: string }> {
  const data = await fetchIntegrationJson<{
    session: { token: string; email: string };
  }>('/integrations/portal/verify-code', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  });
  setPortalSessionToken(data.session.token);
  setPortalEmail(data.session.email);
  return data.session;
}

export async function fetchPortalMyRequests(): Promise<BrandRequestPublic[]> {
  const data = await fetchIntegrationJson<{ requests: BrandRequestPublic[] }>(
    '/integrations/portal/me/requests',
    { headers: portalHeaders() },
  );
  return data.requests;
}

export async function fetchPortalMyBrands(): Promise<
  { brandId: string; brandName: string; status: string; templates: BrandRequestPublic['templates'] }[]
> {
  const data = await fetchIntegrationJson<{
    brands: { brandId: string; brandName: string; status: string; templates: BrandRequestPublic['templates'] }[];
  }>('/integrations/portal/me/brands', { headers: portalHeaders() });
  return data.brands;
}

export async function fetchPortalCatalog(): Promise<IntegrationCatalog> {
  const data = await fetchIntegrationJson<{ catalog: IntegrationCatalog }>(
    '/integrations/portal/catalog',
  );
  return data.catalog;
}

export async function submitPortalAmendment(payload: {
  brandId: string;
  name: string;
  team?: string;
  notes?: string;
  templates: { otp: string[]; notify: string[]; email: string[] };
}): Promise<BrandRequestPublic> {
  const data = await fetchIntegrationJson<{ request: BrandRequestPublic }>(
    '/integrations/portal/amendments',
    {
      method: 'POST',
      headers: portalHeaders(),
      body: JSON.stringify(payload),
    },
  );
  return data.request;
}

export async function renewCredentialByAppId(
  token: string,
  appId: string,
  body: { reviewedBy?: string; reason?: string } = {},
): Promise<{
  success: boolean;
  message: string;
  credential: AdminCredentialSummary;
  application: { applicationId: string; brandId: string; name: string; environment: string; status: string };
  notifications: { customerEmailSent: boolean; adminEmailSent: boolean };
}> {
  return fetchIntegrationJson(
    `/integrations/admin/credentials/${encodeURIComponent(appId)}/renew`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(body),
    },
  );
}

