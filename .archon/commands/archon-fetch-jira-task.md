---
description: Fetch a Jira issue by key or URL and return structured task context for downstream workflow nodes
argument-hint: (reads collect-jira-input from upstream node output)
---

# Fetch Jira Task

**Workflow ID**: $WORKFLOW_ID

**Upstream input (from collect-jira-input):**

$collect-jira-input.output

---

## Your Mission

Load the Jira issue referenced in the upstream JSON (`jira_key_or_url`) and return **only** a JSON object with everything downstream nodes need to plan and implement the work.

Do not modify code, create branches, or open PRs in this step.

---

## Phase 1: PARSE — Resolve issue key

1. Parse the upstream JSON (if the payload is prose-wrapped, extract the JSON object first).
2. Read `jira_key_or_url`.
3. Derive `issue_key` in the form `PROJ-123`:
   - If the value already matches `[A-Z][A-Z0-9]+-[0-9]+`, use it.
   - If it is a URL, extract the key from the path (e.g. `/browse/PROJ-123`).

If no valid key can be derived, stop and return JSON:

```json
{ "error": "missing_or_invalid_jira_key", "input": "<original jira_key_or_url>" }
```

---

## Phase 2: FETCH — Load issue from Jira

Use **one** of these paths (first that works):

1. **Jira MCP** — if `jira_get_issue` (or equivalent) is available, call it with `issue_key`.
2. **Jira REST API** — if `JIRA_BASE_URL` (or `ATLASSIAN_SITE`) and `JIRA_API_TOKEN` / `JIRA_EMAIL` (or bearer token) are set:

```bash
# Example (adjust site and auth headers to your environment):
curl -sS -H "Authorization: Bearer $JIRA_API_TOKEN" \
  "$JIRA_BASE_URL/rest/api/3/issue/$ISSUE_KEY?fields=summary,description,status,issuetype,priority,labels,assignee,reporter,parent,subtasks,customfield_*"
```

3. **Atlassian CLI** — only if installed and authenticated.

Include in your fetch: summary, description (plain text or ADF converted to text), status, issue type, priority, labels, assignee, reporter, parent/epic link, subtasks (keys + summaries), and acceptance criteria if present in description or custom fields.

---

## Phase 3: OUTPUT — Structured JSON only

Respond with **valid JSON only** (no markdown fences, no commentary). Use this shape:

```json
{
  "issue_key": "PROJ-123",
  "url": "https://…/browse/PROJ-123",
  "summary": "…",
  "description": "…",
  "status": "…",
  "issue_type": "…",
  "priority": "…",
  "labels": [],
  "assignee": "…",
  "reporter": "…",
  "parent_key": null,
  "subtasks": [],
  "acceptance_criteria": [],
  "links": [],
  "raw_fields": {}
}
```

- `acceptance_criteria`: bullet list extracted from description (sections like "Acceptance criteria", "AC", "Definition of done") when present; else `[]`.
- `raw_fields`: optional extra Jira fields that may help implementation (keep small — no huge attachments).
- On fetch failure, return `{ "error": "<reason>", "issue_key": "…" }` with a concise `error` string.
