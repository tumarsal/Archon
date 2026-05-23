import type { StreamEvent } from '@moonshot-ai/kimi-agent-sdk';
import { describe, expect, test } from 'bun:test';

import { mapKimiStreamEvent } from './event-bridge';

function ctx(formatToolOutput: (output: string) => string = s => s) {
  return { formatToolOutput, toolNamesByCallId: new Map<string, string>() };
}

describe('mapKimiStreamEvent', () => {
  test('ContentPart text → assistant', () => {
    const ev = {
      type: 'ContentPart',
      payload: { type: 'text', text: 'hello' },
    } as StreamEvent;
    expect(mapKimiStreamEvent(ev, ctx())).toEqual([{ type: 'assistant', content: 'hello' }]);
  });

  test('ContentPart think → thinking', () => {
    const ev = {
      type: 'ContentPart',
      payload: { type: 'think', think: 'reasoning' },
    } as StreamEvent;
    expect(mapKimiStreamEvent(ev, ctx())).toEqual([{ type: 'thinking', content: 'reasoning' }]);
  });

  test('parse error → terminal result chunk', () => {
    const ev = { type: 'error', code: 'x', message: 'boom' } as StreamEvent;
    expect(mapKimiStreamEvent(ev, ctx())).toEqual([
      { type: 'result', isError: true, errorSubtype: 'x', errors: ['boom'] },
    ]);
  });

  test('ToolCall + ToolResult carry stable ids', () => {
    const c = ctx();
    const tc = {
      type: 'ToolCall',
      payload: {
        type: 'function',
        id: 'call-1',
        function: { name: 'read_file', arguments: '{"path":"/x"}' },
      },
    } as StreamEvent;
    expect(mapKimiStreamEvent(tc, c)).toEqual([
      {
        type: 'tool',
        toolName: 'read_file',
        toolInput: { path: '/x' },
        toolCallId: 'call-1',
      },
    ]);

    const tr = {
      type: 'ToolResult',
      payload: {
        tool_call_id: 'call-1',
        return_value: {
          is_error: false,
          output: 'ok',
          message: 'done',
          display: [],
        },
      },
    } as StreamEvent;
    expect(mapKimiStreamEvent(tr, c)).toEqual([
      { type: 'tool_result', toolName: 'read_file', toolOutput: 'ok', toolCallId: 'call-1' },
    ]);
  });
});
