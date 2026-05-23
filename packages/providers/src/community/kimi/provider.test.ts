import { beforeEach, describe, expect, mock, test } from 'bun:test';

import { createMockLogger } from '../../test/mocks/logger';

const mockLogger = createMockLogger();
mock.module('@archon/paths', () => ({
  createLogger: mock(() => mockLogger),
}));

/** Scripted Kimi stream events per test (Turn async iterator). */
let scriptedEvents: { type: string; payload?: unknown }[] = [];
/** Resolved RunResult.status after scripted replay. */
let turnStatus: 'finished' | 'cancelled' | 'max_steps_reached' = 'finished';

function createTurnMock() {
  return {
    async *[Symbol.asyncIterator]() {
      for (const ev of scriptedEvents) {
        yield ev;
      }
      return { status: turnStatus, steps: 1 };
    },
    approve: mock(async () => {}),
    interrupt: mock(async () => {}),
    get result(): Promise<{ status: typeof turnStatus; steps?: number }> {
      return Promise.resolve({ status: turnStatus, steps: 1 });
    },
  };
}

let latestTurn: ReturnType<typeof createTurnMock>;

const mockSession = {
  sessionId: 'kimi-session-test',
  prompt: mock((_content: string) => {
    latestTurn = createTurnMock();
    return latestTurn;
  }),
  close: mock(async () => {}),
};

const mockCreateSession = mock(() => mockSession);

mock.module('@moonshot-ai/kimi-agent-sdk', () => ({
  createSession: mockCreateSession,
  formatContentOutput: mock((x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x))),
  parseConfig: mock(() => ({ defaultModel: null, defaultThinking: false, models: [] })),
}));

import { KimiProvider } from './provider';

describe('KimiProvider', () => {
  beforeEach(() => {
    scriptedEvents = [];
    turnStatus = 'finished';
    mockCreateSession.mockClear();
    mockSession.prompt.mockClear();
    mockSession.close.mockClear();
  });

  test('yields assistant chunks and terminal result', async () => {
    scriptedEvents = [{ type: 'ContentPart', payload: { type: 'text', text: 'Hi' } }];
    const provider = new KimiProvider();
    const chunks = [];
    for await (const c of provider.sendQuery('ping', '/tmp')) {
      chunks.push(c);
    }
    expect(chunks.some(x => x.type === 'assistant' && x.content === 'Hi')).toBe(true);
    const results = chunks.filter(x => x.type === 'result');
    expect(results).toHaveLength(1);
    expect(results[0]?.sessionId).toBe('kimi-session-test');
    expect(mockCreateSession).toHaveBeenCalled();
    const opts = mockCreateSession.mock.calls[0]?.[0] as { yoloMode?: boolean };
    expect(opts?.yoloMode).toBe(true);
  });

  test('defaults model when omitted', async () => {
    scriptedEvents = [];
    const provider = new KimiProvider();
    for await (const _ of provider.sendQuery('x', '/cwd')) {
      // drain stream
    }
    const opts = mockCreateSession.mock.calls[0]?.[0] as { model?: string };
    expect(opts?.model).toBe('kimi-latest');
  });

  test('emits error terminal chunk when turn fails', async () => {
    scriptedEvents = [];
    turnStatus = 'cancelled';
    const provider = new KimiProvider();
    const chunks = [];
    for await (const c of provider.sendQuery('x', '/cwd')) {
      chunks.push(c);
    }
    const last = chunks[chunks.length - 1];
    expect(last?.type).toBe('result');
    if (last?.type === 'result') {
      expect(last.isError).toBe(true);
    }
  });
});
