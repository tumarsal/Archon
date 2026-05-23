/** Kimi Wire QuestionRequest payload (subset used for headless dismiss). */
export interface KimiQuestionRequestPayload {
  id: string;
  tool_call_id: string;
  questions: {
    question: string;
    header?: string;
    options: { label: string; description?: string }[];
    multi_select?: boolean;
  }[];
}

/**
 * Build answers that auto-dismiss interactive questions in headless Archon runs.
 * Uses each question's text as the map key and the first option label when present.
 */
export function buildDismissQuestionAnswers(
  payload: KimiQuestionRequestPayload
): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const item of payload.questions) {
    const key = item.header?.trim() || item.question;
    const firstLabel = item.options[0]?.label;
    answers[key] = firstLabel ?? '';
  }
  return answers;
}
