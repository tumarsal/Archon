/**
 * Cross-provider model tier classification and remapping.
 *
 * Provider selection never uses model strings (#1463). When a workflow names a
 * model from another vendor (e.g. `model: sonnet` with defaultAssistant: codex),
 * remap to an equivalent tier on the resolved provider before sendQuery.
 */

export type ModelTier = 'fast' | 'standard' | 'premium' | 'long_context';

export type ModelFamily = 'claude' | 'codex' | 'kimi' | 'pi' | 'unknown';

const KIMI_MODEL_KEYS = new Set(['kimi-for-coding', 'kimi-k2-thinking-turbo']);

const PROVIDER_TIER_MODELS: Record<string, Record<ModelTier, string>> = {
  claude: {
    fast: 'haiku',
    standard: 'sonnet',
    premium: 'opus',
    long_context: 'opus[1m]',
  },
  codex: {
    fast: 'gpt-5.3-codex',
    standard: 'gpt-5.3-codex',
    premium: 'gpt-5.3-codex',
    long_context: 'gpt-5.3-codex',
  },
  kimi: {
    fast: 'kimi-for-coding',
    standard: 'kimi-for-coding',
    premium: 'kimi-k2-thinking-turbo',
    long_context: 'kimi-k2-thinking-turbo',
  },
};

export function classifyModelTier(model: string): ModelTier {
  const m = model.toLowerCase();

  if (m.includes('[1m]') || m.includes('long-context') || m.includes('long_context')) {
    return 'long_context';
  }
  if (/\b1m\b/.test(m) && (m.includes('opus') || m.includes('claude'))) {
    return 'long_context';
  }

  if (
    m.includes('thinking') ||
    m.includes('k2-thinking') ||
    m.includes('opus') ||
    /\bo[13]\b/.test(m) ||
    m.includes('o1-') ||
    m.includes('o3-')
  ) {
    return 'premium';
  }

  if (
    m.includes('haiku') ||
    m.includes('mini') ||
    m.includes('flash') ||
    (m.includes('turbo') && !m.includes('thinking')) ||
    m.includes('lite')
  ) {
    return 'fast';
  }

  return 'standard';
}

export function classifyModelFamily(model: string): ModelFamily {
  const trimmed = model.trim();
  if (!trimmed) return 'unknown';

  const m = trimmed.toLowerCase();

  if (trimmed.includes('/')) return 'pi';

  if (m.startsWith('kimi-') || KIMI_MODEL_KEYS.has(m)) return 'kimi';

  if (m.includes('gpt-') || m.includes('codex')) return 'codex';

  if (
    m.includes('claude') ||
    m.includes('sonnet') ||
    m.includes('opus') ||
    m.includes('haiku') ||
    m.startsWith('anthropic/')
  ) {
    return 'claude';
  }

  return 'unknown';
}

export function isModelNativeToProvider(model: string, providerId: string): boolean {
  const family = classifyModelFamily(model);
  if (family === 'unknown') return false;
  return family === providerId;
}

function tierModelForProvider(providerId: string, tier: ModelTier): string | undefined {
  return PROVIDER_TIER_MODELS[providerId]?.[tier];
}

export interface RemapModelResult {
  model: string | undefined;
  remapped: boolean;
  tier: ModelTier;
  reason?: string;
}

/**
 * Map a workflow model string to a native model for `targetProviderId`.
 * Unknown families pass through; native models are unchanged.
 */
export function remapModelForProvider(
  model: string | undefined,
  targetProviderId: string,
  assistantDefaults?: { model?: string }
): RemapModelResult {
  const trimmed = model?.trim();
  if (!trimmed) {
    const fallback = assistantDefaults?.model?.trim();
    return {
      model: fallback || undefined,
      remapped: false,
      tier: 'standard',
    };
  }

  const tier = classifyModelTier(trimmed);

  if (isModelNativeToProvider(trimmed, targetProviderId)) {
    return { model: trimmed, remapped: false, tier };
  }

  if (targetProviderId === 'pi') {
    const piDefault = assistantDefaults?.model?.trim();
    if (piDefault?.includes('/')) {
      return {
        model: piDefault,
        remapped: true,
        tier,
        reason: `pi_assistant_default (${trimmed} is not a Pi provider/model ref)`,
      };
    }
    return {
      model: trimmed,
      remapped: false,
      tier,
      reason: 'pi_no_assistant_model_ref',
    };
  }

  const tierModel = tierModelForProvider(targetProviderId, tier);
  if (tierModel && tierModel !== trimmed) {
    return {
      model: tierModel,
      remapped: true,
      tier,
      reason: `tier_${tier}`,
    };
  }

  const assistantModel = assistantDefaults?.model?.trim();
  if (assistantModel && assistantModel !== trimmed) {
    return {
      model: assistantModel,
      remapped: true,
      tier,
      reason: 'assistant_default',
    };
  }

  return { model: trimmed, remapped: false, tier };
}
