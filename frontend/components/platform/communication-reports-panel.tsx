'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Download, Mail, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { OpsLogsAuthError } from '@/lib/ops-logs';
import {
  downloadCommunicationReport,
  shareCommunicationReportByEmail,
  fetchCommunicationCalendar,
  type ReportExportFormat,
  fetchCommunicationOverview,
  fetchCommunicationTransactionDetail,
  fetchCommunicationTransactions,
  type AccountSummary,
  type CommunicationOverview,
  type CommunicationTransaction,
  type DailySeriesPoint,
} from '@/lib/communication-reports';
import {
  REPORT_TIMEZONE,
  daysInCalendarMonth,
  parseReportDateYmd,
  weekdayIndexMondayFirst,
} from '@/lib/report-date';
import { ReportExportDialog } from '@/components/platform/report-export-dialog';

const WEEKDAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border bg-background/60 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

interface Props {
  /** YYYY-MM-DD in reporting timezone (provided by server to avoid hydration drift). */
  initialDate: string;
}

function calendarPartsFromYmd(ymd: string) {
  const { year, month } = parseReportDateYmd(ymd);
  return { year, month };
}

export function CommunicationReportsPanel({ initialDate }: Props) {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeFrom, setRangeFrom] = useState(initialDate);
  const [rangeTo, setRangeTo] = useState(initialDate);
  const [calYear, setCalYear] = useState(() => calendarPartsFromYmd(initialDate).year);
  const [calMonth, setCalMonth] = useState(() => calendarPartsFromYmd(initialDate).month);
  const [calendarDays, setCalendarDays] = useState<Record<string, number>>({});
  const [overview, setOverview] = useState<CommunicationOverview | null>(null);
  const [dailySeries, setDailySeries] = useState<DailySeriesPoint[]>([]);
  const [transactions, setTransactions] = useState<CommunicationTransaction[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<string>('');
  const [detail, setDetail] = useState<CommunicationTransaction | null>(null);
  const [detailBody, setDetailBody] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dialogMode, setDialogMode] = useState<'export' | 'email' | null>(null);

  const queryDate = useMemo(() => {
    if (rangeMode) return { from: rangeFrom, to: rangeTo };
    return { date: selectedDate };
  }, [rangeMode, rangeFrom, rangeTo, selectedDate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, tx, cal] = await Promise.all([
        fetchCommunicationOverview(queryDate),
        fetchCommunicationTransactions({ ...queryDate, brandId: selectedAccount || undefined, limit: 50 }),
        fetchCommunicationCalendar(calYear, calMonth),
      ]);
      setAuthRequired(false);
      setOverview(ov.overview);
      setDailySeries(ov.dailySeries || []);
      setTransactions(tx.transactions);
      setCalendarDays(cal.days);
    } catch (err) {
      if (err instanceof OpsLogsAuthError) {
        setAuthRequired(true);
        setError('Ops authentication required.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load reports');
      }
    } finally {
      setLoading(false);
    }
  }, [queryDate, selectedAccount, calYear, calMonth]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSelectedDate(initialDate);
    setRangeFrom(initialDate);
    setRangeTo(initialDate);
    const { year, month } = calendarPartsFromYmd(initialDate);
    setCalYear(year);
    setCalMonth(month);
  }, [initialDate]);

  const accounts: AccountSummary[] = overview?.accounts ?? [];
  const maxSeries = Math.max(1, ...dailySeries.map((d) => d.total));

  async function openDetail(tx: CommunicationTransaction) {
    const id = tx.transactionId || tx.messageId;
    if (!id) return;
    try {
      const res = await fetchCommunicationTransactionDetail(id);
      setDetail(res.transaction);
      setDetailBody(res.transaction.messageBody ?? null);
    } catch {
      setDetail(tx);
      setDetailBody(null);
    }
  }

  const monthLabel = new Date(calYear, calMonth - 1, 1).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Communication Reports</h1>
          <p className="text-sm text-muted-foreground">
            Reporting day:{' '}
            <span className="font-medium text-foreground">
              {rangeMode ? `${rangeFrom} → ${rangeTo}` : selectedDate}
            </span>
            {' · '}
            {REPORT_TIMEZONE}
            {overview && !overview.mongoConfigured && (
              <span className="ml-2 text-amber-600 dark:text-amber-400">(MongoDB not configured — metrics empty)</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('mr-1 h-4 w-4', loading && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={authRequired}
            onClick={() => setDialogMode('export')}
          >
            <Download className="mr-1 h-4 w-4" />
            Export
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={authRequired}
            onClick={() => setDialogMode('email')}
          >
            <Mail className="mr-1 h-4 w-4" />
            Send email
          </Button>
        </div>
      </div>

      <ReportExportDialog
        open={dialogMode !== null}
        onOpenChange={(open) => { if (!open) setDialogMode(null); }}
        mode={dialogMode === 'email' ? 'email' : 'export'}
        query={
          rangeMode
            ? { from: rangeFrom, to: rangeTo, brandId: selectedAccount || undefined }
            : { date: selectedDate, brandId: selectedAccount || undefined }
        }
        onExport={async (format: ReportExportFormat) => {
          await downloadCommunicationReport({
            ...queryDate,
            brandId: selectedAccount || undefined,
            format,
          });
        }}
        onSendEmail={async (recipient, format) => {
          await shareCommunicationReportByEmail({
            recipient,
            format,
            date: rangeMode ? undefined : selectedDate,
            from: rangeMode ? rangeFrom : undefined,
            toDate: rangeMode ? rangeTo : undefined,
            brandId: selectedAccount || undefined,
          });
        }}
      />

      {authRequired && (
        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100">
          Set your ops admin token to view communication reports (same token as Approvals).
        </p>
      )}
      {error && !authRequired && (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="rounded-xl border p-4">
          <div className="mb-3 flex items-center justify-between">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                const m = calMonth === 1 ? 12 : calMonth - 1;
                const y = calMonth === 1 ? calYear - 1 : calYear;
                setCalMonth(m);
                setCalYear(y);
              }}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-medium">{monthLabel}</span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                const m = calMonth === 12 ? 1 : calMonth + 1;
                const y = calMonth === 12 ? calYear + 1 : calYear;
                setCalMonth(m);
                setCalYear(y);
              }}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
            {WEEKDAY_LABELS.map((label, index) => (
              <span key={`weekday-${index}`} aria-hidden>
                {label}
              </span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {(() => {
              const firstYmd = `${calYear}-${String(calMonth).padStart(2, '0')}-01`;
              const leading = weekdayIndexMondayFirst(firstYmd);
              const totalDays = daysInCalendarMonth(calYear, calMonth);
              const cells: ReactNode[] = [];
              for (let i = 0; i < leading; i += 1) {
                cells.push(<span key={`pad-${i}`} className="py-1.5" aria-hidden />);
              }
              for (let day = 1; day <= totalDays; day += 1) {
                const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const count = calendarDays[dateStr] || 0;
                const active = !rangeMode && dateStr === selectedDate;
                cells.push(
                  <button
                    key={dateStr}
                    type="button"
                    className={cn(
                      'relative rounded-md py-1.5 text-xs hover:bg-muted',
                      active && 'bg-primary text-primary-foreground hover:bg-primary',
                    )}
                    onClick={() => {
                      setRangeMode(false);
                      setSelectedDate(dateStr);
                    }}
                  >
                    {day}
                    {count > 0 && (
                      <span
                        className={cn(
                          'absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-emerald-500',
                          active && 'bg-primary-foreground',
                        )}
                        title={`${count} communication(s)`}
                      />
                    )}
                  </button>,
                );
              }
              return cells;
            })()}
          </div>
          <div className="mt-4 space-y-2 border-t pt-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={rangeMode}
                onChange={(e) => setRangeMode(e.target.checked)}
              />
              Custom date range
            </label>
            {rangeMode && (
              <div className="flex flex-col gap-2">
                <input
                  type="date"
                  className="rounded border px-2 py-1 text-sm"
                  value={rangeFrom}
                  onChange={(e) => setRangeFrom(e.target.value)}
                />
                <input
                  type="date"
                  className="rounded border px-2 py-1 text-sm"
                  value={rangeTo}
                  onChange={(e) => setRangeTo(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {overview && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total communications" value={overview.overall.totalCommunications} />
              <Stat label="SMS" value={overview.overall.smsTransactions} />
              <Stat label="Email" value={overview.overall.emailTransactions} />
              <Stat label="Success rate" value={`${overview.overall.successRatePct}%`} />
              <Stat label="Successful" value={overview.overall.successful} />
              <Stat label="Failed" value={overview.overall.failed} />
              <Stat label="Unknown" value={overview.overall.unknown} />
              <Stat label="Active tenants" value={overview.overall.activeTenantAccounts} />
            </div>
          )}

          {dailySeries.length > 0 && (
            <div className="rounded-xl border p-4">
              <p className="mb-3 text-sm font-medium">Volume over time</p>
              <div className="flex h-24 items-end gap-1">
                {dailySeries.map((p) => (
                  <div key={p.date} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className="w-full rounded-t bg-primary/80"
                      style={{ height: `${Math.max(4, (p.total / maxSeries) * 100)}%` }}
                      title={`${p.date}: ${p.total}`}
                    />
                    <span className="text-[9px] text-muted-foreground">{p.date.slice(8)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Account summary</p>
              <select
                className="rounded border px-2 py-1 text-sm"
                value={selectedAccount}
                onChange={(e) => setSelectedAccount(e.target.value)}
              >
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.tenantId} value={a.brandId || a.tenantId}>
                    {a.accountName}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-2">Account</th>
                    <th className="py-2 pr-2 text-right">SMS</th>
                    <th className="py-2 pr-2 text-right">Email</th>
                    <th className="py-2 pr-2 text-right">Total</th>
                    <th className="py-2 pr-2 text-right">Failed</th>
                    <th className="py-2 text-right">Success %</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        No account activity for the selected {rangeMode ? 'range' : 'day'}.
                      </td>
                    </tr>
                  )}
                  {accounts.map((a) => (
                    <tr key={a.tenantId} className="border-b border-border/60">
                      <td className="py-2 pr-2 font-medium">{a.accountName}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{a.sms}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{a.email}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{a.total}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{a.failed}</td>
                      <td className="py-2 text-right tabular-nums">{a.successRatePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border p-4">
            <p className="mb-3 text-sm font-medium">Transactions</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-2">Time</th>
                    <th className="py-2 pr-2">Account</th>
                    <th className="py-2 pr-2">Type</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2 pr-2">Provider</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        No transactions for the selected filters.
                      </td>
                    </tr>
                  )}
                  {transactions.map((t) => (
                    <tr
                      key={t.transactionId || t.messageId || `${t.timestamp}-${t.accountName}`}
                      className="border-b"
                    >
                      <td className="py-2 pr-2 whitespace-nowrap text-xs">
                        {t.timestamp ? new Date(t.timestamp).toLocaleString('en-IN') : '—'}
                      </td>
                      <td className="py-2 pr-2">{t.accountName}</td>
                      <td className="py-2 pr-2">{t.communicationType}</td>
                      <td className="py-2 pr-2">{t.status}</td>
                      <td className="py-2 pr-2">{t.provider || '—'}</td>
                      <td className="py-2">
                        <Button
                          variant="ghost"
                          className="h-auto px-0 text-xs text-primary underline-offset-2 hover:underline"
                          onClick={() => void openDetail(t)}
                        >
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {detail && (
            <div className="rounded-xl border border-dashed p-4 text-sm">
              <div className="flex items-start justify-between">
                <p className="font-medium">Transaction detail</p>
                <Button variant="ghost" size="sm" onClick={() => { setDetail(null); setDetailBody(null); }}>
                  Close
                </Button>
              </div>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                <li>Account: {detail.accountName}</li>
                <li>ID: {detail.transactionId || detail.messageId}</li>
                <li>Recipient: {detail.recipientMasked}</li>
                <li>Status: {detail.status}</li>
                <li>Attempts: {detail.attemptCount}</li>
                {detail.failureReason && <li>Failure: {detail.failureReason}</li>}
              </ul>
              {detail.status === 'failed' && detailBody && (
                <pre className="mt-3 max-h-40 overflow-auto rounded bg-muted p-2 text-xs text-foreground">
                  {detailBody}
                </pre>
              )}
              {detail.status === 'success' && (
                <p className="mt-2 text-xs text-muted-foreground">Message body is not shown for successful deliveries.</p>
              )}
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Also see{' '}
            <Link href="/platform/notify" className="text-primary underline">
              Notify monitoring
            </Link>{' '}
            for live failure feeds.
          </p>
        </div>
      </div>
    </div>
  );
}