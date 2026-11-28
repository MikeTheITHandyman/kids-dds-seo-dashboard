import { ReactNode } from 'react';
import SystemAlertBanner from '@/components/dashboard/SystemAlertBanner';
import DashboardNavigation from '@/components/dashboard/DashboardNavigation';
import { getActiveClientConfig, getAllClients } from '@/lib/clients';
import { getSessionClientAccess } from '@/lib/client-auth';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const [access, allClients, activeClient] = await Promise.all([
    getSessionClientAccess(),
    getAllClients(),
    getActiveClientConfig(),
  ]);

  const visibleClients =
    access.isSuperAdmin || access.allowedClientIds === null
      ? allClients
      : allClients.filter(c => access.allowedClientIds!.includes(c.id));

  return (
    <DashboardNavigation
      banner={<SystemAlertBanner />}
      activeClient={activeClient}
      clients={visibleClients}
      isSuperAdmin={access.isSuperAdmin}
    >
      {children}
    </DashboardNavigation>
  );
}
