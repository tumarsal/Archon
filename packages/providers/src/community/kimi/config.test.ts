import { describe, expect, test } from 'bun:test';

import { parseKimiConfig } from './config';

describe('parseKimiConfig', () => {
  test('extracts known string/boolean fields', () => {
    const parsed = parseKimiConfig({
      model: 'kimi-for-coding',
      thinking: true,
      yoloMode: false,
      executable: '/opt/bin/kimi',
      shareDir: '/tmp/kimi-share',
      env: { KIMI_API_KEY: 'x', IGNORE_ME: 1 },
    });
    expect(parsed.model).toBe('kimi-for-coding');
    expect(parsed.thinking).toBe(true);
    expect(parsed.yoloMode).toBe(false);
    expect(parsed.executable).toBe('/opt/bin/kimi');
    expect(parsed.shareDir).toBe('/tmp/kimi-share');
    expect(parsed.env).toEqual({ KIMI_API_KEY: 'x' });
  });

  test('returns empty object for invalid shapes', () => {
    expect(parseKimiConfig({ model: 123 })).toEqual({});
  });
});
