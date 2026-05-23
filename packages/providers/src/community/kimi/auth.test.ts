import { describe, expect, test } from 'bun:test';

import { assertKimiAuthenticated } from './auth';

describe('assertKimiAuthenticated', () => {
  test('passes when KIMI_API_KEY is set', () => {
    expect(() =>
      assertKimiAuthenticated(() => false, undefined, { KIMI_API_KEY: 'sk-test' })
    ).not.toThrow();
  });

  test('passes when isLoggedIn returns true', () => {
    expect(() => assertKimiAuthenticated(() => true, undefined, {})).not.toThrow();
  });

  test('throws when no credentials', () => {
    expect(() => assertKimiAuthenticated(() => false, undefined, {})).toThrow(/kimi login/i);
  });
});
