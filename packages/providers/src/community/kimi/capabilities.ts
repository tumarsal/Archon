import type { ProviderCapabilities } from '../../types';

/**
 * Kimi capabilities — conservative flags aligned with what KimiProvider wires.
 * `structuredOutput` is best-effort (prompt augmentation + JSON parse), like Pi.
 */
export const KIMI_CAPABILITIES: ProviderCapabilities = {
  sessionResume: true,
  mcp: false,
  hooks: false,
  skills: false,
  agents: false,
  toolRestrictions: false,
  structuredOutput: true,
  envInjection: true,
  costControl: false,
  effortControl: false,
  thinkingControl: true,
  fallbackModel: false,
  sandbox: false,
};
