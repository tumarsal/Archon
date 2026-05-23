import type { ContentPart, StreamEvent } from '@moonshot-ai/kimi-agent-sdk';

import type { MessageChunk } from '../../types';

function isParseErrorEvent(
  event: StreamEvent
): event is { type: 'error'; code: string; message: string } {
  return (
    typeof event === 'object' &&
    event !== null &&
    'type' in event &&
    (event as { type: string }).type === 'error'
  );
}

function parseToolArguments(raw: string | null | undefined): Record<string, unknown> {
  if (raw === null || raw === undefined || raw === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export interface KimiEventBridgeContext {
  formatToolOutput: (output: string | ContentPart[]) => string;
  /** Filled on `ToolCall`, read on `ToolResult`. */
  toolNamesByCallId: Map<string, string>;
}

/**
 * Maps one Kimi SDK stream event to zero or more Archon `MessageChunk`s.
 */
export function mapKimiStreamEvent(
  event: StreamEvent,
  ctx: KimiEventBridgeContext
): MessageChunk[] {
  if (isParseErrorEvent(event)) {
    return [
      {
        type: 'result',
        isError: true,
        errorSubtype: event.code,
        errors: [event.message],
      },
    ];
  }

  switch (event.type) {
    case 'ContentPart': {
      const part = event.payload;
      if (part.type === 'text') {
        return [{ type: 'assistant', content: part.text }];
      }
      if (part.type === 'think') {
        return [{ type: 'thinking', content: part.think }];
      }
      return [];
    }
    case 'ToolCall': {
      ctx.toolNamesByCallId.set(event.payload.id, event.payload.function.name);
      return [
        {
          type: 'tool',
          toolName: event.payload.function.name,
          toolInput: parseToolArguments(event.payload.function.arguments),
          toolCallId: event.payload.id,
        },
      ];
    }
    case 'ToolResult': {
      const rawOut = event.payload.return_value.output;
      const textOut = ctx.formatToolOutput(rawOut);
      const toolCallId = event.payload.tool_call_id;
      const chunks: MessageChunk[] = [];
      if (event.payload.return_value.is_error) {
        chunks.push({
          type: 'system',
          content: `⚠️ Tool result error: ${event.payload.return_value.message}`,
        });
      }
      chunks.push({
        type: 'tool_result',
        toolName: ctx.toolNamesByCallId.get(toolCallId) ?? '(kimi)',
        toolOutput: textOut,
        toolCallId,
      });
      return chunks;
    }
    default:
      return [];
  }
}
