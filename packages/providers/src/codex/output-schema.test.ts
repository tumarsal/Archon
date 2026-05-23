import { describe, test, expect } from 'bun:test';
import { normalizeCodexOutputSchema } from './output-schema';

describe('normalizeCodexOutputSchema', () => {
  test('adds additionalProperties: false to root object schema', () => {
    const schema = {
      type: 'object',
      properties: { summary: { type: 'string' } },
      required: ['summary'],
    };

    expect(normalizeCodexOutputSchema(schema)).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { summary: { type: 'string' } },
      required: ['summary'],
    });
  });

  test('normalizes archon-workflow-builder extract-intent schema', () => {
    const schema = {
      type: 'object',
      properties: {
        workflow_name: { type: 'string' },
        description: { type: 'string' },
        trigger_phrases: { type: 'string' },
        proposed_nodes: { type: 'string' },
        execution_mode: { type: 'string', enum: ['dag', 'loop'] },
      },
      required: [
        'workflow_name',
        'description',
        'trigger_phrases',
        'proposed_nodes',
        'execution_mode',
      ],
    };

    const normalized = normalizeCodexOutputSchema(schema);
    expect(normalized.additionalProperties).toBe(false);
  });

  test('recurses into nested object properties', () => {
    const schema = {
      type: 'object',
      properties: {
        meta: {
          type: 'object',
          properties: { count: { type: 'number' } },
        },
      },
    };

    const normalized = normalizeCodexOutputSchema(schema);
    expect(normalized.additionalProperties).toBe(false);
    expect((normalized.properties as Record<string, unknown>).meta).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { count: { type: 'number' } },
    });
  });

  test('preserves explicit additionalProperties', () => {
    const schema = {
      type: 'object',
      additionalProperties: { type: 'string' },
      properties: { id: { type: 'string' } },
    };

    expect(normalizeCodexOutputSchema(schema).additionalProperties).toEqual({ type: 'string' });
  });

  test('does not mutate the input schema', () => {
    const schema = {
      type: 'object',
      properties: { a: { type: 'string' } },
    };

    normalizeCodexOutputSchema(schema);
    expect(schema).not.toHaveProperty('additionalProperties');
  });
});
