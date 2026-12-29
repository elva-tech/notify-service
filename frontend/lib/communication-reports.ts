import { API_BASE_URL } from '@/lib/config';
import { adminHeaders, getOpsAdminToken } from '@/lib/integration-api';
import { OpsLogsAuthError } from '@/lib/ops-logs';

export interface CommunicationOverview {
  mongoConfigured: boolean;
  overall: {
    totalCommunications: number;
    smsTransactions: number;
    emailTransactions: number;
    successful: number;
    failed: number;
    unknown: number;
    pending: number;
    successRatePct: number;
    activeTenantAccounts: number;
  };
  email: {
    total: number;
    successful: number;
    failed: number;
    unknown: number;
    usedFallback: number;
    providerUsage: Record<string, number>;
  };
  sms: {
    total: number;
    successful: number;
    failed: number;
    unknown: number;
    pending: number;
    providerUsage: Record<string, number>;
  };
  providerUsage: Record<string, number>;
  accounts: AccountSummary[];
}

export interface AccountSummary {
  tenantId: string;
  accountName: string;
  brandId: string | null;
  sms: number;
  email: number;
  total: number;
  successful: number;
  failed: number;
  unknown: number;
  pending: number;
  successRatePct: number;
  providerUsage: Record<string, number>;
}

export interface CommunicationTransaction {
  channel: string;
  communicationType: string;
  transactionId: string | null;
  messageId: string | null;
  tenantId: string;
  accountName: string;
  provider: string | null;
  status: string;
  recipientMasked: string | null;
  attemptCount: number;
  failureReason: string | null;
  timestamp: string | null;
  credentialRef?: string | null;
}

export interface DailySeriesPoint {
  date: string;
  email: number;
  sms: number;
  total: number;
}

function opsInit(): RequestInit {
  const token = getOpsAdminToken().trim();
  if (!token) {
    throw new OpsLogsAuthError('Ops authentication required.');
  }
  return { headers: adminHeaders(token), cache: 'no-store' };
}

async function fetchJson<T>(path: string, params?: URLSearchParams): Promise<T> {
  const qs = params?.toString();
  const url = `${API_BASE_URL}${path}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url, opsInit());
  if (res.status === 401 || res.status === 403) {
    throw new OpsLogsAuthError('Ops authentication required.');
  }
  const body = await res.json() as { success?: boolean; message?: string };
  if (!res.ok || body.success === false) {
    throw new Error(body.message || `Request failed (${res.status})`);
  }
  return body as T;
}

export async function fetchCommunicationOverview(opts: {
  date?: string;
  from?: string;
  to?: string;
}): Promise<{ overview: CommunicationOverview; dailySeries: DailySeriesPoint[]; timezone: string }> {
  const params = new URLSearchParams();
  if (opts.from && opts.to) {
    params.set('from', opts.from);
    params.set('to', opts.to);
  } else if (opts.date) {
    params.set('date', opts.date);
  }
  const body = await fetchJson<{
    overview: CommunicationOverview;
    dailySeries: DailySeriesPoint[];
    timezone: string;
  }>(pathWithQuery('/ops/communication-reports/overview', params));
  return {
    overview: body.overview,
    dailySeries: body.dailySeries ?? [],
    timezone: body.timezone,
  };
}

function pathWithQuery(path: string, params: URLSearchParams) {
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export async function fetchCommunicationCalendar(year: number, month: number) {
  const params = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  return fetchJson<{ days: Record<string, number>; timezone: string }>(
    pathWithQuery('/ops/communication-reports/calendar', params),
  );
}

export async function fetchCommunicationTransactions(opts: {
  date?: string;
  from?: string;
  to?: string;
  brandId?: string;
  channel?: string;
  status?: string;
  limit?: number;
  offset?: number;
}) {
  const params = new URLSearchParams();
  if (opts.from && opts.to) {
    params.set('from', opts.from);
    params.set('to', opts.to);
  } else if (opts.date) {
    params.set('date', opts.date);
  }
  if (opts.brandId) params.set('brandId', opts.brandId);
  if (opts.channel) params.set('channel', opts.channel);
  if (opts.status) params.set('status', opts.status);
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.offset) params.set('offset', String(opts.offset));
  return fetchJson<{ transactions: CommunicationTransaction[]; total: number }>(
    pathWithQuery('/ops/communication-reports/transactions', params),
  );
}

export async function fetchCommunicationTransactionDetail(id: string) {
  return fetchJson<{ transaction: CommunicationTransaction & { messageBody?: string } }>(
    `/ops/communication-reports/transactions/${encodeURIComponent(id)}`,
  );
}

export type ReportExportFormat = 'csv' | 'pdf';

function buildReportQueryParams(opts: {
  date?: string;
  from?: string;
  to?: string;
  brandId?: string;
  format?: ReportExportFormat;
  includeFailedBodies?: boolean;
}) {
  const params = new URLSearchParams();
  if (opts.from && opts.to) {
    params.set('from', opts.from);
    params.set('to', opts.to);
  } else if (opts.date) {
    params.set('date', opts.date);
  }
  if (opts.brandId) params.set('brandId', opts.brandId);
  if (opts.format) params.set('format', opts.format);
  if (opts.includeFailedBodies) params.set('includeFailedBodies', '1');
  return params;
}

export async function downloadCommunicationReport(opts: {
  date?: string;
  from?: string;
  to?: string;
  brandId?: string;
  format?: ReportExportFormat;
}): Promise<void> {
  const format = opts.format ?? 'csv';
  const params = buildReportQueryParams({ ...opts, format });
  const url = `${API_BASE_URL}/ops/communication-reports/export?${params.toString()}`;
  const res = await fetch(url, opsInit());
  if (res.status === 401 || res.status === 403) {
    throw new OpsLogsAuthError('Ops authentication required.');
  }
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  const label = opts.date || `${opts.from}-${opts.to}`;
  a.download = `elva-communication-report-${label}.${format}`;
  a.click();
  URL.revokeObjectURL(objectUrl);
}

export async function shareCommunicationReportByEmail(opts: {
  recipient: string;
  format: ReportExportFormat;
  date?: string;
  from?: string;
  toDate?: string;
  brandId?: string;
}): Promise<void> {
  const token = getOpsAdminToken().trim();
  if (!token) {
    throw new OpsLogsAuthError('Ops authentication required.');
  }
  const res = await fetch(`${API_BASE_URL}/ops/communication-reports/share-email`, {
    method: 'POST',
    headers: {
      ...adminHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: opts.recipient,
      format: opts.format,
      date: opts.date,
      from: opts.from,
      toDate: opts.toDate,
      brandId: opts.brandId,
    }),
  });
  const body = await res.json() as { success?: boolean; message?: string };
  if (res.status === 401 || res.status === 403) {
    throw new OpsLogsAuthError('Ops authentication required.');
  }
  if (!res.ok || body.success === false) {
    throw new Error(body.message || `Send failed (${res.status})`);
  }
}