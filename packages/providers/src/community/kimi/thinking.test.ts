import { describe, expect, test } from 'bun:test';

import { resolveKimiThinking } from './thinking';

describe('resolveKimiThinking', () => {
  test('maps Claude-style thinking strings', () => {
    expect(resolveKimiThinking({ thinking: 'disabled' }, {}, false)).toBe(false);
    expect(resolveKimiThinking({ thinking: 'enabled' }, {}, false)).toBe(true);
    expect(resolveKimiThinking({ thinking: 'adaptive' }, {}, false)).toBe(true);
  });

  test('maps thinking objects', () => {
    expect(resolveKimiThinking({ thinking: { type: 'disabled' } }, {}, true)).toBe(false);
    expect(resolveKimiThinking({ thinking: { type: 'enabled' } }, {}, false)).toBe(true);
  });

  test('falls back to assistant config then Kimi default', () => {
    expect(resolveKimiThinking(undefined, { thinking: true }, false)).toBe(true);
    expect(resolveKimiThinking(undefined, {}, true)).toBe(true);
  });
});
