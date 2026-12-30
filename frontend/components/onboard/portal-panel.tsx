'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, LogOut, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  clearPortalSessionToken,
  fetchPortalCatalog,
  fetchPortalMyBrands,
  fetchPortalMyRequests,
  getPortalEmail,
  getPortalSessionToken,
  sendPortalLoginCode,
  submitPortalAmendment,
  verifyPortalLoginCode,
  type BrandRequestPublic,
  type IntegrationCatalog,
} from '@/lib/integration-api';

export function PortalPanel() {
  const [phase, setPhase] = useState<'email' | 'code' | 'signed-in'>('email');
  const [email, setEmail] = useState(getPortalEmail());
  const [code, setCode] = useState('');
  const [requests, setRequests] = useState<BrandRequestPublic[]>([]);
  const [brands, setBrands] = useState<
    { brandId: string; brandName: string; status: string; templates: BrandRequestPublic['templates'] }[]
  >([]);
  const [catalog, setCatalog] = useState<IntegrationCatalog | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [otpTemplates, setOtpTemplates] = useState<Record<string, boolean>>({});
  const [notifyTemplates, setNotifyTemplates] = useState<Record<string, boolean>>({});
  const [emailTemplates, setEmailTemplates] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const signedIn = Boolean(getPortalSessionToken());

  const loadSignedIn = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqs, myBrands, cat] = await Promise.all([
        fetchPortalMyRequests(),
        fetchPortalMyBrands(),
        fetchPortalCatalog(),
      ]);
      setRequests(reqs);
      setBrands(myBrands);
      setCatalog(cat);
      const otpDefaults: Record<string, boolean> = {};
      const notifyDefaults: Record<string, boolean> = {};
      const emailDefaults: Record<string, boolean> = {};
      for (const item of cat.otp) otpDefaults[item.templateKey] = false;
      for (const item of cat.notify) notifyDefaults[item.templateKey] = false;
      for (const item of cat.email) emailDefaults[item.templateKey] = false;
      setOtpTemplates(otpDefaults);
      setNotifyTemplates(notifyDefaults);
      setEmailTemplates(emailDefaults);
      if (myBrands[0]) {
        setSelectedBrandId(myBrands[0].brandId);
        const b = myBrands[0];
        for (const k of b.templates.otp) otpDefaults[k] = true;
        for (const k of b.templates.notify) notifyDefaults[k] = true;
        for (const k of b.templates.email ?? []) emailDefaults[k] = true;
        setOtpTemplates({ ...otpDefaults });
        setNotifyTemplates({ ...notifyDefaults });
        setEmailTemplates({ ...emailDefaults });
      }
      setPhase('signed-in');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portal');
      clearPortalSessionToken();
      setPhase('email');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (signedIn) {
      loadSignedIn();
    }
  }, [signedIn, loadSignedIn]);

  const selectedBrand = useMemo(
    () => brands.find((b) => b.brandId === selectedBrandId) ?? null,
    [brands, selectedBrandId],
  );

  function applyBrandTemplates(brandId: string) {
    const brand = brands.find((b) => b.brandId === brandId);
    if (!brand || !catalog) return;
    const otp: Record<string, boolean> = {};
    const notify: Record<string, boolean> = {};
    const emailT: Record<string, boolean> = {};
    for (const item of catalog.otp) otp[item.templateKey] = brand.templates.otp.includes(item.templateKey);
    for (const item of catalog.notify) {
      notify[item.templateKey] = brand.templates.notify.includes(item.templateKey);
    }
    for (const item of catalog.email) {
      emailT[item.templateKey] = (brand.templates.email ?? []).includes(item.templateKey);
    }
    setOtpTemplates(otp);
    setNotifyTemplates(notify);
    setEmailTemplates(emailT);
  }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await sendPortalLoginCode(email.trim());
      setPhase('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send code');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await verifyPortalLoginCode(email.trim(), code.trim());
      setEmail(session.email);
      await loadSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid code');
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    clearPortalSessionToken();
    setPhase('email');
    setRequests([]);
    setBrands([]);
  }

  async function handleAmendment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBrandId) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const templates = {
        otp: Object.entries(otpTemplates)
          .filter(([, on]) => on)
          .map(([k]) => k),
        notify: Object.entries(notifyTemplates)
          .filter(([, on]) => on)
          .map(([k]) => k),
        email: Object.entries(emailTemplates)
          .filter(([, on]) => on)
          .map(([k]) => k),
      };
      const req = await submitPortalAmendment({
        brandId: selectedBrandId,
        name: name.trim() || 'Integrator',
        notes: notes.trim() || undefined,
        templates,
      });
      setSuccess(`Change request ${req.id} submitted — ops will review in Approvals.`);
      const reqs = await fetchPortalMyRequests();
      setRequests(reqs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed');
    } finally {
      setLoading(false);
    }
  }

  if (phase !== 'signed-in' && !signedIn) {
    return (
      <div className="mx-auto max-w-md space-y-6 rounded-xl border bg-card p-6 shadow-sm">
        <div>
          <h1 className="text-xl font-semibold">Integrator portal</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in with the email you used for onboarding to view requests and request template changes.
          </p>
        </div>
        {phase === 'email' ? (
          <form onSubmit={handleSendCode} className="space-y-4">
            <label className="block space-y-1 text-sm">
              <span>Work email</span>
              <input
                className="h-10 w-full rounded-md border bg-background px-3"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send sign-in code
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <p className="text-sm text-muted-foreground">Code sent to {email}</p>
            <label className="block space-y-1 text-sm">
              <span>6-digit code</span>
              <input
                className="h-10 w-full rounded-md border bg-background px-3 font-mono tracking-widest"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={loading} className="w-full">
              Verify & continue
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setPhase('email')}>
              Use a different email
            </Button>
          </form>
        )}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <p className="text-center text-sm">
          <Link href="/onboard" className="text-primary hover:underline">
            New integration request
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">My integration requests</h1>
          <p className="text-sm text-muted-foreground">Signed in as {email || 'your email'}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={logout}>
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </header>

      {error ? <p className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700">{error}</p> : null}
      {success ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-800">{success}</p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">History</h2>
        <div className="space-y-3">
          {requests.map((r) => (
            <article key={r.id} className="rounded-lg border bg-card p-4 text-sm">
              <p className="font-mono text-xs text-muted-foreground">{r.id}</p>
              <p className="font-medium">
                {r.requestKind === 'amendment' ? 'Template change' : 'Onboarding'} · {r.brandName} (
                {r.brandId})
              </p>
              <p className="capitalize text-muted-foreground">{r.status}</p>
              <p className="text-xs">{new Date(r.submittedAt).toLocaleString()}</p>
            </article>
          ))}
        </div>
      </section>

      {brands.length > 0 && catalog ? (
        <section className="space-y-4 rounded-xl border bg-card p-5">
          <h2 className="text-lg font-medium">Request template add-ons or changes</h2>
          <p className="text-sm text-muted-foreground">
            Updates require ELVA ops approval. API keys stay the same; scopes update after approval.
          </p>
          <form onSubmit={handleAmendment} className="space-y-4">
            <label className="block space-y-1 text-sm">
              <span>Brand</span>
              <select
                className="h-10 w-full rounded-md border bg-background px-3"
                value={selectedBrandId}
                onChange={(e) => {
                  setSelectedBrandId(e.target.value);
                  applyBrandTemplates(e.target.value);
                }}
              >
                {brands.map((b) => (
                  <option key={b.brandId} value={b.brandId}>
                    {b.brandName} ({b.brandId}) — {b.status}
                  </option>
                ))}
              </select>
            </label>
            {selectedBrand ? (
              <p className="text-xs text-muted-foreground">
                Current: OTP [{selectedBrand.templates.otp.join(', ') || 'none'}] · Notify [
                {selectedBrand.templates.notify.join(', ') || 'none'}] · Email [
                {(selectedBrand.templates.email ?? []).join(', ') || 'none'}]
              </p>
            ) : null}
            <label className="block space-y-1 text-sm">
              <span>Your name</span>
              <input
                className="h-10 w-full rounded-md border bg-background px-3"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {(['otp', 'notify', 'email'] as const).map((bucket) => {
              const list =
                bucket === 'otp' ? catalog.otp : bucket === 'notify' ? catalog.notify : catalog.email;
              const state =
                bucket === 'otp' ? otpTemplates : bucket === 'notify' ? notifyTemplates : emailTemplates;
              const setState =
                bucket === 'otp'
                  ? setOtpTemplates
                  : bucket === 'notify'
                    ? setNotifyTemplates
                    : setEmailTemplates;
              const title =
                bucket === 'otp'
                  ? 'SMS OTP templates'
                  : bucket === 'notify'
                    ? 'SMS notify templates'
                    : 'Email templates';
              return (
                <fieldset key={bucket} className="space-y-2">
                  <legend className="text-sm font-medium">{title}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {list.map((item) => (
                      <label key={item.templateKey} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={state[item.templateKey] ?? false}
                          onChange={(e) =>
                            setState((prev) => ({ ...prev, [item.templateKey]: e.target.checked }))
                          }
                        />
                        {item.templateKey}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
            <label className="block space-y-1 text-sm">
              <span>Notes for ops (optional)</span>
              <textarea
                className="min-h-[80px] w-full rounded-md border bg-background px-3 py-2"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Submit for approval
            </Button>
          </form>
        </section>
      ) : null}

      <p className="text-center text-sm">
        <Link href="/onboard" className="text-primary hover:underline">
          Submit a new brand onboarding request
        </Link>
      </p>
    </div>
  );
}