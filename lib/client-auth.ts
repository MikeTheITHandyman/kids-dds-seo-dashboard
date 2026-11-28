import { auth } from '@/auth';
import { adminDb } from './firebase-admin';
import {
  DEFAULT_CLIENT_ID,
  UserRole,
  isSuperAdminEmail,
} from './clients';

export interface SessionClientAccess {
  authenticated: boolean;
  email: string;
  role: UserRole;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  canRunInteractiveAI: boolean;
  /** `null` means unrestricted access to all clients (SUPER_ADMIN). */
  allowedClientIds: string[] | null;
}

/**
 * Resolves the currently signed-in user's role and authorized clientIds from NextAuth + Firestore.
 */
export async function getSessionClientAccess(): Promise<SessionClientAccess> {
  const session = await auth();
  if (!session?.user?.email) {
    return {
      authenticated: false,
      email: '',
      role: 'VIEWER',
      isSuperAdmin: false,
      isAdmin: false,
      canRunInteractiveAI: false,
      allowedClientIds: [],
    };
  }

  const email = session.user.email.toLowerCase().trim();
  const rawRole = String((session.user as any).role || 'VIEWER').toUpperCase();
  const isSuperAdmin = isSuperAdminEmail(email) || rawRole === 'SUPER_ADMIN';

  let role: UserRole = isSuperAdmin
    ? 'SUPER_ADMIN'
    : (['ADMIN', 'ANALYST', 'VIEWER'].includes(rawRole) ? (rawRole as UserRole) : 'VIEWER');

  if (isSuperAdmin) {
    return {
      authenticated: true,
      email,
      role: 'SUPER_ADMIN',
      isSuperAdmin: true,
      isAdmin: true,
      canRunInteractiveAI: true,
      allowedClientIds: null, // All clients allowed
    };
  }

  let allowedClientIds: string[] = [DEFAULT_CLIENT_ID];

  if (adminDb && adminDb.collection) {
    try {
      let matchedDoc: any = null;
      const snap = await adminDb.collection('users').where('email', '==', email).limit(1).get();
      if (!snap.empty) {
        matchedDoc = snap.docs[0];
      } else {
        const allSnap = await adminDb.collection('users').get();
        matchedDoc = allSnap.docs.find(
          (d: any) => (d.data()?.email || '').toLowerCase().trim() === email
        );
      }

      if (matchedDoc) {
        const data = matchedDoc.data() || {};
        if (data.role && ['SUPER_ADMIN', 'ADMIN', 'ANALYST', 'VIEWER'].includes(String(data.role).toUpperCase())) {
          role = String(data.role).toUpperCase() as UserRole;
        }
        if (role === 'SUPER_ADMIN') {
          return {
            authenticated: true,
            email,
            role: 'SUPER_ADMIN',
            isSuperAdmin: true,
            isAdmin: true,
            canRunInteractiveAI: true,
            allowedClientIds: null,
          };
        }
        if (Array.isArray(data.clientIds) && data.clientIds.length > 0) {
          allowedClientIds = data.clientIds.map((id: any) => String(id).trim()).filter(Boolean);
        }
      }
    } catch (e) {
      console.error('Error loading user client permissions:', e);
    }
  }

  const isAdmin = role === 'ADMIN';
  const canRunInteractiveAI = role === 'ADMIN' || role === 'ANALYST';

  return {
    authenticated: true,
    email,
    role,
    isSuperAdmin: false,
    isAdmin,
    canRunInteractiveAI,
    allowedClientIds,
  };
}

/**
 * Checks whether the session has permission to access a specific clientId.
 */
export function canAccessClient(access: SessionClientAccess, clientId: string): boolean {
  if (!access.authenticated) return false;
  if (access.isSuperAdmin || access.allowedClientIds === null) return true;
  return access.allowedClientIds.includes(clientId);
}
