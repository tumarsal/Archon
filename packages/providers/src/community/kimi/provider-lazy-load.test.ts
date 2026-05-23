/**
 * Kimi SDK must not resolve at module-import time for registry bootstrap paths.
 */
import { expect, mock, test } from 'bun:test';

let kimiSdkResolved = false;

mock.module('@moonshot-ai/kimi-agent-sdk', () => {
  kimiSdkResolved = true;
  return {};
});

test('registering Kimi does not eagerly load @moonshot-ai/kimi-agent-sdk', async () => {
  const { clearRegistry, getAgentProvider, registerCommunityProviders } =
    await import('../../registry');

  clearRegistry();
  registerCommunityProviders();

  const provider = getAgentProvider('kimi');
  expect(provider.getType()).toBe('kimi');
  expect(provider.getCapabilities()).toBeDefined();
  expect(kimiSdkResolved).toBe(false);
});
