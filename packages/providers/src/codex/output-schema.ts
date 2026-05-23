/**
 * Normalize workflow JSON Schema for Codex structured output.
 *
 * Codex / ChatGPT APIs require `additionalProperties: false` on object schemas
 * (including nested objects). Archon workflow YAML often omits it (Claude accepts
 * the same schema without this field).
 */

function schemaTypes(type: unknown): string[] {
  if (typeof type === 'string') return [type];
  if (Array.isArray(type)) {
    return type.filter((t): t is string => typeof t === 'string');
  }
  return [];
}

function isObjectSchema(node: Record<string, unknown>): boolean {
  const types = schemaTypes(node.type);
  if (types.includes('object')) return true;
  return node.properties !== undefined && types.length === 0;
}

function normalizeSchemaNode(node: unknown): unknown {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    return node;
  }

  const obj: Record<string, unknown> = { ...(node as Record<string, unknown>) };

  if (isObjectSchema(obj) && obj.additionalProperties === undefined) {
    obj.additionalProperties = false;
  }

  if (
    obj.properties !== undefined &&
    typeof obj.properties === 'object' &&
    !Array.isArray(obj.properties)
  ) {
    const normalized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj.properties as Record<string, unknown>)) {
      normalized[key] = normalizeSchemaNode(value);
    }
    obj.properties = normalized;
  }

  if (
    obj.patternProperties !== undefined &&
    typeof obj.patternProperties === 'object' &&
    !Array.isArray(obj.patternProperties)
  ) {
    const normalized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj.patternProperties as Record<string, unknown>)) {
      normalized[key] = normalizeSchemaNode(value);
    }
    obj.patternProperties = normalized;
  }

  if (obj.items !== undefined) {
    obj.items = Array.isArray(obj.items)
      ? obj.items.map(normalizeSchemaNode)
      : normalizeSchemaNode(obj.items);
  }

  for (const combiner of ['allOf', 'anyOf', 'oneOf'] as const) {
    const branch = obj[combiner];
    if (Array.isArray(branch)) {
      obj[combiner] = branch.map(normalizeSchemaNode);
    }
  }

  if (obj.not !== undefined) {
    obj.not = normalizeSchemaNode(obj.not);
  }

  for (const defsKey of ['definitions', '$defs'] as const) {
    const defs = obj[defsKey];
    if (defs !== undefined && typeof defs === 'object' && !Array.isArray(defs)) {
      const normalized: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(defs as Record<string, unknown>)) {
        normalized[key] = normalizeSchemaNode(value);
      }
      obj[defsKey] = normalized;
    }
  }

  return obj;
}

/** Deep-clone and enforce Codex output-schema constraints. */
export function normalizeCodexOutputSchema(
  schema: Record<string, unknown>
): Record<string, unknown> {
  return normalizeSchemaNode(schema) as Record<string, unknown>;
}
