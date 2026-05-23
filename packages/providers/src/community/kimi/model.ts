import type { KimiProviderDefaults } from '../../types';

/**
 * Resolve Kimi model name for `--model` (config.toml model key, not API id).
 * Returns undefined when CLI should use `default_model` from ~/.kimi/config.toml.
 */
export function resolveKimiModel(
  requestModel: string | undefined,
  kimiConfig: KimiProviderDefaults,
  configDefaultModel: string | null
): string | undefined {
  const explicit = requestModel?.trim() || kimiConfig.model?.trim();
  if (explicit) return explicit;
  const fromConfig = configDefaultModel?.trim();
  if (fromConfig) return fromConfig;
  return undefined;
}
