import { NextResponse } from 'next/server';
import { fetchGA4AvailableEvents } from '@/lib/ga4-api';
import { getActiveClientId, getClientConfig } from '@/lib/clients';
import { canAccessClient, getSessionClientAccess } from '@/lib/client-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await getSessionClientAccess();
  if (!access.authenticated) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const clientId = await getActiveClientId(searchParams.get('clientId'));

    if (!canAccessClient(access, clientId)) {
      return NextResponse.json(
        { events: [], error: 'Forbidden: You do not have access to this client' },
        { status: 403 }
      );
    }

    const client = await getClientConfig(clientId);
    const requestedPropertyId = searchParams.get('propertyId') || '';
    const propertyId =
      access.isSuperAdmin && requestedPropertyId ? requestedPropertyId : client.ga4PropertyId;

    if (!propertyId) {
      return NextResponse.json({
        events: [],
        error: 'No GA4 Property ID configured for this client',
      });
    }

    const result = await fetchGA4AvailableEvents(propertyId, '90daysAgo', 'today');
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json(
      { events: [], error: e.message || 'Failed to discover GA4 events' },
      { status: 500 }
    );
  }
}
