import type { KimiProviderDefaults } from '../../types';
import type { NodeConfig } from '../../types';

/**
 * Map Archon DAG `thinking` (Claude-shaped) to Kimi CLI boolean flag.
 * Unrecognized shapes fall back to config / Kimi default_thinking.
 */
export function resolveKimiThinking(
  nodeConfig: NodeConfig | undefined,
  kimiConfig: KimiProviderDefaults,
  configDefaultThinking: boolean
): boolean {
  const raw = nodeConfig?.thinking;
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string') {
    if (raw === 'disabled') return false;
    if (raw === 'enabled' || raw === 'adaptive') return true;
  }
  if (raw !== null && typeof raw === 'object' && 'type' in raw) {
    const t = (raw as { type: string }).type;
    if (t === 'disabled') return false;
    if (t === 'enabled' || t === 'adaptive') return true;
  }

  if (typeof kimiConfig.thinking === 'boolean') {
    return kimiConfig.thinking;
  }
  return configDefaultThinking;
}
