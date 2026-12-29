'use client';

import { useState } from 'react';
import { Mail, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type ReportExportFormat = 'csv' | 'pdf';

interface ReportQuery {
  date?: string;
  from?: string;
  to?: string;
  brandId?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'export' | 'email';
  query: ReportQuery;
  onExport: (format: ReportExportFormat) => Promise<void>;
  onSendEmail: (recipient: string, format: ReportExportFormat) => Promise<void>;
}

export function ReportExportDialog({
  open,
  onOpenChange,
  mode,
  query,
  onExport,
  onSendEmail,
}: Props) {
  const [format, setFormat] = useState<ReportExportFormat>('csv');
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const periodLabel = query.from && query.to ? `${query.from} → ${query.to}` : query.date || '';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'export') {
        await onExport(format);
      } else {
        await onSendEmail(recipient.trim(), format);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-6">
        <DialogTitle className="flex items-center gap-2">
          {mode === 'export' ? <Download className="h-5 w-5" /> : <Mail className="h-5 w-5" />}
          {mode === 'export' ? 'Export report' : 'Send report by email'}
        </DialogTitle>
        <DialogDescription>
          {mode === 'export'
            ? 'Download the detailed transaction list for the current view.'
            : 'Email the same summary as the daily report, with the detailed export attached.'}
          {periodLabel ? ` Period: ${periodLabel}.` : ''}
        </DialogDescription>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {mode === 'email' && (
            <div>
              <label className="text-xs font-medium text-muted-foreground" htmlFor="report-recipient">
                Recipient email
              </label>
              <input
                id="report-recipient"
                type="email"
                required
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                placeholder="ops@company.com"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-muted-foreground">Attachment format</p>
            <div className="mt-2 flex gap-2">
              {(['csv', 'pdf'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={cn(
                    'flex-1 rounded-md border px-3 py-2 text-sm uppercase',
                    format === f ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted',
                  )}
                  onClick={() => setFormat(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              CSV includes up to 500 transactions. PDF includes a summary plus the first 80 rows.
              Successful message bodies are never included.
            </p>
          </div>

          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {mode === 'export' ? 'Download' : 'Send email'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}