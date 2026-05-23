import { isRegisteredProvider, registerProvider } from '../../registry';

import { KIMI_CAPABILITIES } from './capabilities';
import { KimiProvider } from './provider';

/**
 * Register the Kimi community provider. Idempotent — safe from multiple bootstraps.
 */
export function registerKimiProvider(): void {
  if (isRegisteredProvider('kimi')) return;
  registerProvider({
    id: 'kimi',
    displayName: 'Kimi (Moonshot, community)',
    factory: () => new KimiProvider(),
    capabilities: KIMI_CAPABILITIES,
    builtIn: false,
  });
}
