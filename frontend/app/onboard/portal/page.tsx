import { PortalPanel } from '@/components/onboard/portal-panel';

export const metadata = {
  title: 'Integrator portal | ELVA Notify',
  description: 'View integration requests and request template changes',
};

export default function OnboardPortalPage() {
  return (
    <main className="container py-10">
      <PortalPanel />
    </main>
  );
}