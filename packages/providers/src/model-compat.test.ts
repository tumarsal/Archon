import { describe, expect, test } from 'bun:test';

import {
  classifyModelFamily,
  classifyModelTier,
  isModelNativeToProvider,
  remapModelForProvider,
} from './model-compat';

describe('classifyModelTier', () => {
  test('long_context for opus[1m]', () => {
    expect(classifyModelTier('opus[1m]')).toBe('long_context');
  });

  test('fast for haiku', () => {
    expect(classifyModelTier('haiku')).toBe('fast');
  });

  test('premium for opus and thinking models', () => {
    expect(classifyModelTier('opus')).toBe('premium');
    expect(classifyModelTier('kimi-k2-thinking-turbo')).toBe('premium');
  });

  test('standard for sonnet', () => {
    expect(classifyModelTier('sonnet')).toBe('standard');
  });
});

describe('classifyModelFamily', () => {
  test('pi refs contain slash', () => {
    expect(classifyModelFamily('anthropic/claude-haiku-4-5')).toBe('pi');
  });

  test('claude aliases', () => {
    expect(classifyModelFamily('sonnet')).toBe('claude');
    expect(classifyModelFamily('claude-opus-4-6')).toBe('claude');
  });

  test('codex and kimi', () => {
    expect(classifyModelFamily('gpt-5.3-codex')).toBe('codex');
    expect(classifyModelFamily('kimi-for-coding')).toBe('kimi');
  });
});

describe('isModelNativeToProvider', () => {
  test('sonnet is native to claude only', () => {
    expect(isModelNativeToProvider('sonnet', 'claude')).toBe(true);
    expect(isModelNativeToProvider('sonnet', 'codex')).toBe(false);
  });
});

describe('remapModelForProvider', () => {
  test('native model passes through', () => {
    const result = remapModelForProvider('sonnet', 'claude');
    expect(result.remapped).toBe(false);
    expect(result.model).toBe('sonnet');
  });

  test('sonnet remaps to codex tier model', () => {
    const result = remapModelForProvider('sonnet', 'codex');
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('gpt-5.3-codex');
    expect(result.tier).toBe('standard');
  });

  test('haiku remaps to codex', () => {
    const result = remapModelForProvider('haiku', 'codex');
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('gpt-5.3-codex');
    expect(result.tier).toBe('fast');
  });

  test('opus[1m] remaps to codex long_context tier', () => {
    const result = remapModelForProvider('opus[1m]', 'codex');
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('gpt-5.3-codex');
    expect(result.tier).toBe('long_context');
  });

  test('explicit codex + sonnet remaps (always_foreign)', () => {
    const result = remapModelForProvider('sonnet', 'codex');
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('gpt-5.3-codex');
  });

  test('gpt model remaps to claude standard', () => {
    const result = remapModelForProvider('gpt-5.3-codex', 'claude');
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('sonnet');
  });

  test('kimi tier mapping on kimi provider', () => {
    const fast = remapModelForProvider('haiku', 'kimi');
    expect(fast.model).toBe('kimi-for-coding');

    const premium = remapModelForProvider('opus', 'kimi');
    expect(premium.model).toBe('kimi-k2-thinking-turbo');
  });

  test('pi uses assistant default when model is a claude alias', () => {
    const result = remapModelForProvider('sonnet', 'pi', {
      model: 'anthropic/claude-sonnet-4-6',
    });
    expect(result.remapped).toBe(true);
    expect(result.model).toBe('anthropic/claude-sonnet-4-6');
  });

  test('empty model returns assistant default without remap', () => {
    const result = remapModelForProvider(undefined, 'codex', { model: 'gpt-5.3-codex' });
    expect(result.remapped).toBe(false);
    expect(result.model).toBe('gpt-5.3-codex');
  });
});
