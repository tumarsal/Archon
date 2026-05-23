/**
 * Kimi community provider — `@moonshot-ai/kimi-agent-sdk` over Kimi Code CLI.
 *
 * The SDK is dynamically imported inside `sendQuery()` only so registering this
 * provider never pulls Node builtins / subprocess wiring into callers that
 * never invoke Kimi (mirrors the Pi lazy-load discipline).
 *
 * **Headless workflows:** `yoloMode` defaults to true (configurable via
 * `assistants.kimi.yoloMode` or node `yoloMode`). Without it, tool approvals
 * can stall non-interactive runs. Interactive `ApprovalRequest` events are
 * still answered with `approve_for_session` as a safety net when the CLI
 * emits them despite yolo mode.
 */
import { createLogger } from '@archon/paths';
import type { ContentPart } from '@moonshot-ai/kimi-agent-sdk';

import type {
  IAgentProvider,
  MessageChunk,
  ProviderCapabilities,
  SendQueryOptions,
  TokenUsage,
} from '../../types';

import { KIMI_CAPABILITIES } from './capabilities';
import { parseKimiConfig } from './config';
import { mapKimiStreamEvent } from './event-bridge';
import { augmentPromptForJsonSchema, tryParseStructuredOutput } from './structured-json';

let cachedLog: ReturnType<typeof createLogger> | undefined;
function getLog(): ReturnType<typeof createLogger> {
  if (!cachedLog) cachedLog = createLogger('provider.kimi');
  return cachedLog;
}

export class KimiProvider implements IAgentProvider {
  async *sendQuery(
    prompt: string,
    cwd: string,
    resumeSessionId?: string,
    requestOptions?: SendQueryOptions
  ): AsyncGenerator<MessageChunk> {
    const { createSession, formatContentOutput } = await import('@moonshot-ai/kimi-agent-sdk');

    const assistantConfig = requestOptions?.assistantConfig ?? {};
    const kimiConfig = parseKimiConfig(assistantConfig);

    if (kimiConfig.env) {
      const applied: string[] = [];
      for (const [key, value] of Object.entries(kimiConfig.env)) {
        if (process.env[key] === undefined) {
          process.env[key] = value;
          applied.push(key);
        }
      }
      if (applied.length > 0) {
        getLog().debug({ keys: applied }, 'kimi.config_env_applied');
      }
    }

    let effectivePrompt = prompt;
    const schema = requestOptions?.outputFormat?.schema;
    if (requestOptions?.outputFormat?.type === 'json_schema' && schema) {
      effectivePrompt = augmentPromptForJsonSchema(prompt, schema);
    }

    let model = requestOptions?.model ?? kimiConfig.model;
    if (!model) {
      try {
        const { parseConfig } = await import('@moonshot-ai/kimi-agent-sdk');
        model = parseConfig(kimiConfig.shareDir).defaultModel ?? undefined;
      } catch (err) {
        getLog().debug({ err }, 'kimi.parse_config_failed');
      }
    }
    if (!model) {
      model = 'kimi-latest';
    }

    const nodeThinking = requestOptions?.nodeConfig?.thinking;
    const thinking =
      typeof nodeThinking === 'boolean' ? nodeThinking : (kimiConfig.thinking ?? false);

    const rawNodeYolo = requestOptions?.nodeConfig?.yoloMode;
    const yoloMode = typeof rawNodeYolo === 'boolean' ? rawNodeYolo : (kimiConfig.yoloMode ?? true);

    const sessionEnv: Record<string, string> = {};
    if (kimiConfig.env) {
      for (const [k, v] of Object.entries(kimiConfig.env)) {
        if (sessionEnv[k] === undefined) {
          sessionEnv[k] = v;
        }
      }
    }
    if (requestOptions?.env) {
      Object.assign(sessionEnv, requestOptions.env);
    }

    const session = createSession({
      workDir: cwd,
      sessionId: resumeSessionId,
      model,
      thinking,
      yoloMode,
      executable: kimiConfig.executable,
      env: Object.keys(sessionEnv).length > 0 ? sessionEnv : undefined,
      shareDir: kimiConfig.shareDir,
    });

    let lastTokens: TokenUsage | undefined;
    let assistantTranscript = '';
    let terminalResultEmitted = false;

    const formatToolOutput = (out: string | ContentPart[]): string => formatContentOutput(out);

    const bridgeCtx = {
      formatToolOutput,
      toolNamesByCallId: new Map<string, string>(),
    };

    const turn = session.prompt(effectivePrompt);

    const abortSignal = requestOptions?.abortSignal;
    const onAbort = (): void => {
      void turn.interrupt();
    };
    if (abortSignal) {
      if (abortSignal.aborted) {
        await session.close();
        yield { type: 'result', isError: true, errors: ['Aborted before Kimi turn started'] };
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      for await (const event of turn) {
        if (event.type === 'ApprovalRequest') {
          await turn.approve(event.payload.id, 'approve_for_session');
          continue;
        }
        if (event.type === 'QuestionRequest') {
          yield {
            type: 'system',
            content:
              '⚠️ Kimi QuestionRequest cannot be answered in headless Archon; enable `yoloMode` or use an interactive client.',
          };
          continue;
        }
        if (event.type === 'HookRequest' || event.type === 'ToolCallRequest') {
          continue;
        }

        if (event.type === 'StatusUpdate' && event.payload.token_usage) {
          const tu = event.payload.token_usage;
          const input = tu.input_other + tu.input_cache_read + tu.input_cache_creation;
          lastTokens = {
            input,
            output: tu.output,
            total: input + tu.output,
          };
        }

        const chunks = mapKimiStreamEvent(event, bridgeCtx);
        for (const chunk of chunks) {
          if (chunk.type === 'result') {
            terminalResultEmitted = true;
          }
          if (chunk.type === 'assistant') {
            assistantTranscript += chunk.content;
          }
          yield chunk;
        }
      }

      const runResult = await turn.result;
      const isError = runResult.status !== 'finished';

      let structuredOutput: unknown;
      if (requestOptions?.outputFormat?.type === 'json_schema') {
        structuredOutput = tryParseStructuredOutput(assistantTranscript);
      }

      if (!terminalResultEmitted) {
        yield {
          type: 'result',
          sessionId: session.sessionId,
          ...(lastTokens ? { tokens: lastTokens } : {}),
          ...(structuredOutput !== undefined ? { structuredOutput } : {}),
          ...(isError
            ? {
                isError: true,
                errorSubtype: runResult.status,
                errors: [`Kimi turn status: ${runResult.status}`],
              }
            : {}),
        };
      }
    } finally {
      if (abortSignal) {
        abortSignal.removeEventListener('abort', onAbort);
      }
      await session.close();
    }
  }

  getType(): string {
    return 'kimi';
  }

  getCapabilities(): ProviderCapabilities {
    return KIMI_CAPABILITIES;
  }
}
