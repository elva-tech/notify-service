'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Power, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  fetchAdminBrandSummary,
  getOpsAdminToken,
  purgeAdminBrand,
  setAdminBrandStatus,
  type BrandAdminSummary,
} from '@/lib/integration-api';

type Props = {
  brandId: string;
  onPurged?: () => void;
};

export function BrandAdminControls({ brandId, onPurged }: Props) {
  const [brand, setBrand] = useState<BrandAdminSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);

  const load = useCallback(async () => {
    const token = getOpsAdminToken();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const summary = await fetchAdminBrandSummary(token, brandId);
      setBrand(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load brand');
      setBrand(null);
    } finally {
      setLoading(false);
    }
  }, [brandId]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleActive() {
    const token = getOpsAdminToken();
    if (!token || !brand) return;
    const next = brand.status === 'active' ? 'suspended' : 'active';
    setBusy(true);
    setError(null);
    try {
      const updated = await setAdminBrandStatus(token, brandId, { status: next });
      setBrand(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePurge() {
    const token = getOpsAdminToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await purgeAdminBrand(token, brandId, { preserveHistory: false });
      setConfirmPurge(false);
      onPurged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Loading brand status…
      </p>
    );
  }

  if (!brand) {
    return error ? <p className="text-xs text-red-600">{error}</p> : null;
  }

  const isActive = brand.status === 'active';

  return (
    <div className="space-y-3 rounded-lg border border-dashed p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          Brand status:{' '}
          <span className={isActive ? 'font-semibold text-emerald-600' : 'font-semibold text-amber-600'}>
            {brand.status}
          </span>
          <span className="ml-2 text-xs text-muted-foreground">
            (Notify credentials work only when active)
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          variant={isActive ? 'outline' : 'default'}
          disabled={busy}
          onClick={toggleActive}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
          {isActive ? 'Set inactive' : 'Set active'}
        </Button>
      </div>

      {!confirmPurge ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="border-red-500/40 text-red-700 hover:bg-red-500/10 dark:text-red-300"
          onClick={() => setConfirmPurge(true)}
        >
          <Trash2 className="h-4 w-4" />
          Delete brand completely…
        </Button>
      ) : (
        <div className="space-y-2 rounded-md border border-red-500/30 bg-red-500/5 p-3 text-sm">
          <p className="font-medium text-red-800 dark:text-red-200">
            Removes this brand from JSON + database (credentials, apps, history). Cannot be undone.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-red-600 bg-red-600 text-white hover:bg-red-700"
              disabled={busy}
              onClick={handlePurge}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Confirm delete
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmPurge(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}