import { ApprovalsGate } from '@/components/platform/approvals-gate';
import { CommunicationReportsPanel } from '@/components/platform/communication-reports-panel';
import { formatReportDateYmd } from '@/lib/report-date';

export const metadata = {
  title: 'Communication Reports | ELVA Notify Platform',
  description: 'Admin communication audit dashboard with calendar reporting and tenant breakdowns.',
};

interface PageProps {
  searchParams?: Promise<{ date?: string }>;
}

function isValidReportDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export default async function CommunicationReportsPage({ searchParams }: PageProps) {
  const params = searchParams ? await searchParams : {};
  const requested = typeof params.date === 'string' ? params.date.trim() : '';
  const initialDate = isValidReportDate(requested)
    ? requested
    : formatReportDateYmd(new Date());
  return (
    <ApprovalsGate>
      <article className="max-w-6xl">
        <CommunicationReportsPanel initialDate={initialDate} />
      </article>
    </ApprovalsGate>
  );
}