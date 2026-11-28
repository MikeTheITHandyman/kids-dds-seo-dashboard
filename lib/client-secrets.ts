import crypto from 'crypto';
import { adminDb } from './firebase-admin';
import { DEFAULT_CLIENT_ID } from './clients';

export interface ClientLLMKeySet {
  openaiApiKey?: string;
  anthropicApiKey?: string;
  anthropicWorkspaceId?: string;
  geminiApiKey?: string;
}

export interface MaskedProviderKeyStatus {
  configured: boolean;
  source: 'client' | 'env' | 'none';
  hint: string;
}

export interface ClientLLMKeysStatus {
  clientId: string;
  usesEnvFallback: boolean;
  openai: MaskedProviderKeyStatus;
  claude: MaskedProviderKeyStatus;
  gemini: MaskedProviderKeyStatus;
  updatedAt?: string;
  updatedBy?: string;
}

const COLLECTION_NAME = 'client_secrets';

function getEncryptionKey(): Buffer {
  const seed =
    process.env.CLIENT_KEYS_ENCRYPTION_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.FIREBASE_PRIVATE_KEY ||
    'fallback-local-dev-secret-key';
  return crypto.createHash('sha256').update(seed).digest();
}

export function encryptSecret(plainText: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(cipherText?: string | null): string {
  if (!cipherText) return '';
  if (!cipherText.startsWith('v1:')) {
    return cipherText;
  }
  try {
    const [, ivB64, tagB64, dataB64] = cipherText.split(':');
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (e) {
    console.error('Failed to decrypt client secret:', e);
    return '';
  }
}

export function maskApiKey(key?: string): string {
  if (!key || key.length < 8) return key ? '••••' : '';
  const prefix = key.slice(0, Math.min(7, key.length - 4));
  const suffix = key.slice(-4);
  return `${prefix}••••${suffix}`;
}

interface StoredSecretDoc {
  openaiApiKeyEnc?: string;
  anthropicApiKeyEnc?: string;
  anthropicWorkspaceId?: string;
  geminiApiKeyEnc?: string;
  updatedAt?: string;
  updatedBy?: string;
}

async function getRawStoredSecrets(clientId: string): Promise<StoredSecretDoc> {
  if (!adminDb || !adminDb.collection) return {};
  try {
    const doc = await adminDb.collection(COLLECTION_NAME).doc(clientId).get();
    if (!doc.exists) return {};
    return (doc.data() || {}) as StoredSecretDoc;
  } catch (e) {
    console.error(`Error reading client_secrets for ${clientId}:`, e);
    return {};
  }
}

/**
 * Resolves the effective API keys for a given clientId.
 *
 * CRITICAL BILLING ISOLATION:
 * - `kids-dentist` (DEFAULT_CLIENT_ID) may fall back to process.env keys if no per-client override is saved.
 * - ALL OTHER CLIENTS strictly use ONLY their own saved keys so Kids Dentist's API credits are never billed for other clients.
 */
export async function getEffectiveClientLLMKeys(clientId: string): Promise<ClientLLMKeySet> {
  const stored = await getRawStoredSecrets(clientId);
  const allowEnvFallback = clientId === DEFAULT_CLIENT_ID;

  const clientOpenAI = decryptSecret(stored.openaiApiKeyEnc).trim();
  const clientClaude = decryptSecret(stored.anthropicApiKeyEnc).trim();
  const clientGemini = decryptSecret(stored.geminiApiKeyEnc).trim();
  const clientWorkspace = (stored.anthropicWorkspaceId || '').trim();

  return {
    openaiApiKey: clientOpenAI || (allowEnvFallback ? process.env.OPENAI_API_KEY?.trim() : '') || '',
    anthropicApiKey:
      clientClaude || (allowEnvFallback ? process.env.ANTHROPIC_API_KEY?.trim() : '') || '',
    anthropicWorkspaceId:
      clientWorkspace ||
      (allowEnvFallback ? process.env.ANTHROPIC_WORKSPACE_ID?.trim() : '') ||
      '',
    geminiApiKey: clientGemini || (allowEnvFallback ? process.env.GEMINI_API_KEY?.trim() : '') || '',
  };
}

/**
 * Returns masked key status safe to send to Admin UI components (NEVER returns raw API keys).
 */
export async function getClientLLMKeysStatus(clientId: string): Promise<ClientLLMKeysStatus> {
  const stored = await getRawStoredSecrets(clientId);
  const allowEnvFallback = clientId === DEFAULT_CLIENT_ID;

  const clientOpenAI = decryptSecret(stored.openaiApiKeyEnc).trim();
  const clientClaude = decryptSecret(stored.anthropicApiKeyEnc).trim();
  const clientGemini = decryptSecret(stored.geminiApiKeyEnc).trim();

  const resolveStatus = (
    clientVal: string,
    envVal?: string
  ): MaskedProviderKeyStatus => {
    if (clientVal) {
      return { configured: true, source: 'client', hint: maskApiKey(clientVal) };
    }
    if (allowEnvFallback && envVal && envVal.trim()) {
      return { configured: true, source: 'env', hint: maskApiKey(envVal.trim()) };
    }
    return { configured: false, source: 'none', hint: '' };
  };

  return {
    clientId,
    usesEnvFallback: allowEnvFallback,
    openai: resolveStatus(clientOpenAI, process.env.OPENAI_API_KEY),
    claude: resolveStatus(clientClaude, process.env.ANTHROPIC_API_KEY),
    gemini: resolveStatus(clientGemini, process.env.GEMINI_API_KEY),
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
  };
}

export interface UpdateClientLLMKeysInput {
  openaiApiKey?: string;
  anthropicApiKey?: string;
  anthropicWorkspaceId?: string;
  geminiApiKey?: string;
  clearOpenai?: boolean;
  clearAnthropic?: boolean;
  clearGemini?: boolean;
}

/**
 * Encrypts and stores per-client API keys in the server-only `client_secrets` collection.
 */
export async function saveClientLLMKeys(
  clientId: string,
  input: UpdateClientLLMKeysInput,
  updatedBy: string
): Promise<ClientLLMKeysStatus> {
  const existing = await getRawStoredSecrets(clientId);
  const nextDoc: StoredSecretDoc = {
    ...existing,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };

  if (input.clearOpenai) {
    nextDoc.openaiApiKeyEnc = '';
  } else if (input.openaiApiKey && input.openaiApiKey.trim()) {
    nextDoc.openaiApiKeyEnc = encryptSecret(input.openaiApiKey.trim());
  }

  if (input.clearAnthropic) {
    nextDoc.anthropicApiKeyEnc = '';
    nextDoc.anthropicWorkspaceId = '';
  } else {
    if (input.anthropicApiKey && input.anthropicApiKey.trim()) {
      nextDoc.anthropicApiKeyEnc = encryptSecret(input.anthropicApiKey.trim());
    }
    if (typeof input.anthropicWorkspaceId === 'string') {
      nextDoc.anthropicWorkspaceId = input.anthropicWorkspaceId.trim();
    }
  }

  if (input.clearGemini) {
    nextDoc.geminiApiKeyEnc = '';
  } else if (input.geminiApiKey && input.geminiApiKey.trim()) {
    nextDoc.geminiApiKeyEnc = encryptSecret(input.geminiApiKey.trim());
  }

  if (adminDb && adminDb.collection) {
    await adminDb.collection(COLLECTION_NAME).doc(clientId).set(nextDoc, { merge: true });
  }

  return getClientLLMKeysStatus(clientId);
}
