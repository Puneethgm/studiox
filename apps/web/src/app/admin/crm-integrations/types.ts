// Mirrors apps/api/internal/integrations/crm/{domain.go,operations.go} and
// internal/integrations/llm/domain.go JSON shapes exactly.

export type AuthType = 'bearer' | 'api_key' | 'basic' | 'token_exchange';
export type ProviderStatus = 'draft' | 'active';

export interface AuthFieldDef {
  key: string;
  label: string;
  secret: boolean;
}

export interface CrmProvider {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  authType: AuthType;
  authFieldDefs: AuthFieldDef[];
  // Only meaningful when authType === 'token_exchange' — see the login flow
  // this drives in apps/api/internal/integrations/crm/executor.go.
  tokenLoginPath?: string;
  tokenLoginMethod?: string;
  tokenLoginBodyMapping?: Record<string, string>;
  tokenResponsePath?: string;
  tokenExpiryPath?: string;
  tokenExpirySeconds?: number;
  specSource?: string;
  status: ProviderStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type OperationKey =
  | 'create_lead'
  | 'register_user'
  | 'purchase_membership'
  | 'find_membership_plan'
  | 'get_member'
  | 'list_bookings';

// Display labels only: the keys are the API's and never change.
export const OPERATION_CATALOG: { key: OperationKey; label: string; description: string }[] = [
  { key: 'create_lead', label: 'Create lead', description: 'Register a new prospect' },
  { key: 'register_user', label: 'Create customer account', description: 'Create a customer record with a login' },
  { key: 'purchase_membership', label: 'Charge for a plan', description: 'Charge a customer for a plan' },
  { key: 'find_membership_plan', label: 'Find a plan by price', description: 'Look up a plan by its price' },
  { key: 'get_member', label: 'Get a customer', description: "Fetch one customer's profile" },
  { key: 'list_bookings', label: 'List bookings', description: "Read a location's bookings" },
];

export interface CrmOperation {
  id: string;
  crmProviderId: string;
  operationKey: OperationKey;
  httpMethod: string;
  pathTemplate: string;
  requestMapping: Record<string, unknown>;
  responseMapping: Record<string, unknown>;
  reviewed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CrmConnection {
  id: string;
  studioId: string; // the API still says "studio"; the UI says "business"
  crmProviderId: string;
  status: 'active' | 'disconnected';
  connectedAt: string;
  updatedAt: string;
}

export type LlmProviderName = 'claude' | 'gemini' | 'groq';

export interface AiTaskConfig {
  purpose: string;
  configured: boolean;
  provider?: LlmProviderName;
  model?: string;
  hasApiKey?: boolean;
}

export const LLM_MODELS: Record<LlmProviderName, string[]> = {
  claude: ['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5-20251001'],
  gemini: ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
};

export const CRM_DOC_PARSING_PURPOSE = 'crm_doc_parsing';

export const LLM_PROVIDER_LABELS: Record<LlmProviderName, string> = { claude: 'Claude', gemini: 'Gemini', groq: 'Groq' };

export const AUTH_LABELS: Record<AuthType, string> = {
  bearer: 'Bearer token',
  api_key: 'API key',
  basic: 'Username and password',
  token_exchange: 'Login for a token',
};

/** What the connection check says about one business. `failed` is "couldn't check", never "not connected". */
export type ConnState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none' }
  | { kind: 'connected'; crmProviderId: string; connectedAt?: string };
