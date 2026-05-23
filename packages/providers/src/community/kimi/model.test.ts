import { describe, expect, test } from 'bun:test';

import { resolveKimiModel } from './model';

describe('resolveKimiModel', () => {
  test('prefers request then config then kimi config.toml default', () => {
    expect(resolveKimiModel('node-model', { model: 'cfg' }, 'toml')).toBe('node-model');
    expect(resolveKimiModel(undefined, { model: 'kimi-for-coding' }, 'toml')).toBe(
      'kimi-for-coding'
    );
    expect(resolveKimiModel(undefined, {}, 'kimi-for-coding')).toBe('kimi-for-coding');
  });

  test('returns undefined when no model configured', () => {
    expect(resolveKimiModel(undefined, {}, null)).toBeUndefined();
  });
});
