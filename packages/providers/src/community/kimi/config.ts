import type { KimiProviderDefaults } from '../../types';

export type { KimiProviderDefaults };

/**
 * Parse `.archon/config.yaml` `assistants.kimi` entries into typed defaults.
 * Invalid fields are dropped silently (matches Pi/Codex parsers).
 */
export function parseKimiConfig(raw: Record<string, unknown>): KimiProviderDefaults {
  const result: KimiProviderDefaults = {};

  if (typeof raw.model === 'string') {
    result.model = raw.model;
  }

  if (typeof raw.thinking === 'boolean') {
    result.thinking = raw.thinking;
  }

  if (typeof raw.yoloMode === 'boolean') {
    result.yoloMode = raw.yoloMode;
  }

  if (typeof raw.executable === 'string') {
    result.executable = raw.executable;
  }

  if (typeof raw.shareDir === 'string') {
    result.shareDir = raw.shareDir;
  }

  if (raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)) {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw.env as Record<string, unknown>)) {
      if (typeof value === 'string') {
        env[key] = value;
      }
    }
    if (Object.keys(env).length > 0) {
      result.env = env;
    }
  }

  return result;
}
