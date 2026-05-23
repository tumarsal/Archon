/**
 * Kimi community provider — `@moonshot-ai/kimi-agent-sdk` over Kimi Code CLI (`kimi --wire`).
 *
 * SDK is dynamically imported inside `sendQuery()` only (see provider-lazy-load.test.ts).
 *
 * Headless: `yoloMode` defaults to true (`--yolo`). `QuestionRequest` events are
 * auto-dismissed via `turn.respondQuestion()` when the CLI emits them.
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

import { assertKimiAuthenticated } from './auth';
import { resolveKimiExecutablePath } from './binary-resolver';
import { KIMI_CAPABILITIES } from './capabilities';
import { parseKimiConfig } from './config';
import { mapKimiStreamEvent } from './event-bridge';
import { resolveKimiModel } from './model';
import { buildDismissQuestionAnswers, type KimiQuestionRequestPayload } from './questions';
import { augmentPromptForJsonSchema, tryParseStructuredOutput } from './structured-json';
import { resolveKimiThinking } from './thinking';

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
    const kimiSdk = await import('@moonshot-ai/kimi-agent-sdk');
    const { createSession, formatContentOutput, isLoggedIn, parseConfig } = kimiSdk;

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

    assertKimiAuthenticated(isLoggedIn, kimiConfig.shareDir, sessionEnv);

    const executable = await resolveKimiExecutablePath(kimiConfig.executable);

    let effectivePrompt = prompt;
    const schema = requestOptions?.outputFormat?.schema;
    if (requestOptions?.outputFormat?.type === 'json_schema' && schema) {
      effectivePrompt = augmentPromptForJsonSchema(prompt, schema);
    }

    let parsedKimiConfig: ReturnType<typeof parseConfig>;
    try {
      parsedKimiConfig = parseConfig(kimiConfig.shareDir);
    } catch (err) {
      getLog().debug({ err }, 'kimi.parse_config_failed');
      parsedKimiConfig = { defaultModel: null, defaultThinking: false, models: [] };
    }

    const model = resolveKimiModel(
      requestOptions?.model,
      kimiConfig,
      parsedKimiConfig.defaultModel
    );

    const thinking = resolveKimiThinking(
      requestOptions?.nodeConfig,
      kimiConfig,
      parsedKimiConfig.defaultThinking
    );

    const rawNodeYolo = requestOptions?.nodeConfig?.yoloMode;
    const yoloMode = typeof rawNodeYolo === 'boolean' ? rawNodeYolo : (kimiConfig.yoloMode ?? true);

    const session = createSession({
      workDir: cwd,
      sessionId: resumeSessionId,
      ...(model !== undefined ? { model } : {}),
      thinking,
      yoloMode,
      executable,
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
          const payload = event.payload as KimiQuestionRequestPayload;
          const answers = buildDismissQuestionAnswers(payload);
          const rpcId = (event as { requestId?: string }).requestId ?? payload.id;
          await turn.respondQuestion(rpcId, payload.id, answers);
          getLog().debug({ questionId: payload.id }, 'kimi.question_dismissed');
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
