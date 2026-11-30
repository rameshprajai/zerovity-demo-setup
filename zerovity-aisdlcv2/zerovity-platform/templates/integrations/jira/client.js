'use strict';

/**
 * Zerovity — Jira Cloud REST client
 * ------------------------------------
 * Zero-dependency HTTP client for Jira Cloud, using Node's global `fetch`
 * (Node 18+) — no npm dependency, consistent with the ADO client and the
 * rest of the Zerovity runtime.
 *
 * Targets **Jira Cloud** specifically:
 *   - Core REST API: `/rest/api/3/...` (the "v3" the platform was
 *     originally asked to integrate against — this is real for Jira,
 *     unlike Azure DevOps which has no "v3").
 *   - Agile REST API (boards/sprints): `/rest/agile/1.0/...` — a
 *     separate API root Jira Cloud exposes for Scrum/Kanban board data;
 *     there is no sprint concept in the core `/rest/api/3` surface.
 * Jira Server / Data Center uses different auth and mostly `/rest/api/2/`
 * — not supported by this client.
 *
 * Auth: HTTP Basic with **email:API token** (NOT empty-username like ADO's
 * PAT scheme — Jira Cloud API tokens are paired with the account email).
 *
 * Required configuration (real environment variables, or a project-root
 * `.env.zerovity` file written by `scripts/jira-setup.js` — real env vars
 * always win):
 *   ZEROVITY_JIRA_SITE_URL     e.g. https://your-company.atlassian.net
 *   ZEROVITY_JIRA_EMAIL        the Atlassian account email tied to the token
 *   ZEROVITY_JIRA_API_TOKEN    API token (id.atlassian.com/manage-profile/security/api-tokens)
 *   ZEROVITY_JIRA_PROJECT      project key, e.g. "PROJ"
 */

const { loadEnvFileOnce } = require('./env-file');

const CORE_API_VERSION = '3';

/** @returns {{siteUrl: string, email: string, apiToken: string, project: string}} */
function getConfig() {
  loadEnvFileOnce();
  const siteUrl = process.env.ZEROVITY_JIRA_SITE_URL;
  const email = process.env.ZEROVITY_JIRA_EMAIL;
  const apiToken = process.env.ZEROVITY_JIRA_API_TOKEN;
  const project = process.env.ZEROVITY_JIRA_PROJECT;

  const missing = [];
  if (!siteUrl) missing.push('ZEROVITY_JIRA_SITE_URL');
  if (!email) missing.push('ZEROVITY_JIRA_EMAIL');
  if (!apiToken) missing.push('ZEROVITY_JIRA_API_TOKEN');
  if (!project) missing.push('ZEROVITY_JIRA_PROJECT');
  if (missing.length) {
    throw new Error(
      `[Zerovity] Missing required Jira env var(s): ${missing.join(', ')}. Run /zerovity:jira-setup for setup instructions.`
    );
  }

  return { siteUrl: siteUrl.replace(/\/+$/, ''), email, apiToken, project };
}

function authHeader(email, apiToken) {
  return 'Basic ' + Buffer.from(`${email}:${apiToken}`).toString('base64');
}

/** Low-level request against the core API (`/rest/api/3/...`). */
async function request(pathAndQuery, { method = 'GET', body } = {}) {
  const cfg = getConfig();
  const url = `${cfg.siteUrl}/rest/api/${CORE_API_VERSION}${pathAndQuery}`;
  return doFetch(url, cfg, method, body);
}

/** Low-level request against the Agile API (`/rest/agile/1.0/...`) for board/sprint data. */
async function agileRequest(pathAndQuery, { method = 'GET', body } = {}) {
  const cfg = getConfig();
  const url = `${cfg.siteUrl}/rest/agile/1.0${pathAndQuery}`;
  return doFetch(url, cfg, method, body);
}

async function doFetch(url, cfg, method, body) {
  const headers = {
    Authorization: authHeader(cfg.email, cfg.apiToken),
    Accept: 'application/json',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (err) {
    throw new Error(`[Zerovity] Jira request failed (network error) — ${method} ${url}: ${err.message}`);
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg =
      (json && json.errorMessages && json.errorMessages.join('; ')) ||
      (json && json.errors && JSON.stringify(json.errors)) ||
      res.statusText ||
      'Unknown error';
    throw new Error(`[Zerovity] Jira API error ${res.status} — ${method} ${url}: ${msg}`);
  }
  return json;
}

/** List every project this account can see — useful for diagnosing a wrong ZEROVITY_JIRA_PROJECT key (a mismatched key or a permissions gap both surface as 404s elsewhere). */
async function listProjects() {
  const result = await request('/project/search?maxResults=100');
  return (result.values || []).map((p) => ({ key: p.key, name: p.name, id: p.id }));
}

/** Fetch a single issue by key (e.g. "PROJ-123"). Description comes back as ADF — render it in the caller/command, not here. */
async function getIssue(key, { fields } = {}) {
  const fieldsParam = fields ? `?fields=${encodeURIComponent(fields)}` : '';
  return request(`/issue/${encodeURIComponent(key)}${fieldsParam}`);
}

/** Run a raw JQL search (Jira Cloud /search/jql — legacy /search was removed by Atlassian on 2025-05-01). */
async function searchByJql(jql, { fields = 'summary,status,issuetype,assignee,priority,parent', maxResults = 50 } = {}) {
  const fieldList = String(fields)
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const body = { jql, maxResults, fields: fieldList.length ? fieldList : ['summary', 'status', 'issuetype'] };
  const result = await request('/search/jql', { method: 'POST', body });
  // Normalise to the legacy { issues: [...] } shape callers expect.
  if (Array.isArray(result.issues)) return result;
  if (Array.isArray(result.values)) return { issues: result.values, ...result };
  return { issues: [], ...result };
}

/**
 * Convenience: issues of given type(s)/status(es) assigned to the token's
 * account, newest-priority first.
 */
async function getMyAssignedItems({ issueType = 'Story', statuses = ['To Do', 'In Progress'] } = {}) {
  const cfg = getConfig();
  const statusClause = statuses.map((s) => `"${s.replace(/"/g, '\\"')}"`).join(', ');
  const jql =
    `project = "${cfg.project}" AND issuetype = "${issueType}" AND assignee = currentUser() ` +
    `AND status in (${statusClause}) ORDER BY priority DESC, updated DESC`;
  const result = await searchByJql(jql);
  return (result.issues || []).map(mapIssueSummary);
}

function mapIssueSummary(issue) {
  return {
    key: issue.key,
    id: issue.id,
    title: issue.fields && issue.fields.summary,
    status: issue.fields && issue.fields.status && issue.fields.status.name,
    type: issue.fields && issue.fields.issuetype && issue.fields.issuetype.name,
    priority: issue.fields && issue.fields.priority && issue.fields.priority.name,
    parentKey: issue.fields && issue.fields.parent && issue.fields.parent.key,
  };
}

/** Wrap a plain-text string as a minimal Atlassian Document Format (ADF) doc — required by the v3 comment/description write APIs. */
function textToAdf(text) {
  return {
    type: 'doc',
    version: 1,
    content: String(text)
      .split(/\n{2,}/)
      .map((para) => ({
        type: 'paragraph',
        content: para.length ? [{ type: 'text', text: para }] : [],
      })),
  };
}

/** Append a comment to an issue. */
async function addComment(key, text) {
  return request(`/issue/${encodeURIComponent(key)}/comment`, {
    method: 'POST',
    body: { body: textToAdf(text) },
  });
}

/** List the transitions available FROM an issue's current status (Jira transitions are always issue-instance-specific). */
async function getAvailableTransitions(key) {
  const result = await request(`/issue/${encodeURIComponent(key)}/transitions`);
  return (result.transitions || []).map((t) => ({ id: t.id, name: t.name, to: t.to && t.to.name }));
}

/** Move an issue through a named transition (case-insensitive match against available transitions). */
async function transitionIssue(key, transitionName) {
  const transitions = await getAvailableTransitions(key);
  const match = transitions.find((t) => t.name.toLowerCase() === String(transitionName).toLowerCase());
  if (!match) {
    const available = transitions.map((t) => t.name).join(', ') || '(none)';
    throw new Error(
      `[Zerovity] No transition named "${transitionName}" is available for ${key} from its current status. Available: ${available}`
    );
  }
  return request(`/issue/${encodeURIComponent(key)}/transitions`, {
    method: 'POST',
    body: { transition: { id: match.id } },
  });
}

/** Identity of the API token owner. */
async function whoAmI() {
  const me = await request('/myself');
  return { accountId: me.accountId, displayName: me.displayName, emailAddress: me.emailAddress };
}

/**
 * Resolve an Epic's children. Jira has no single universal "parent" field
 * across project types, so this tries the modern `parent` JQL clause
 * (team-managed / newer company-managed projects) first, falling back to
 * the classic "Epic Link" custom field (discovered by name via /field)
 * for older company-managed projects.
 */
async function getEpicChildren(epicKey) {
  try {
    const result = await searchByJql(`parent = ${epicKey}`);
    if (result.issues) return result.issues.map(mapIssueSummary);
  } catch {
    // fall through to the Epic Link field lookup below
  }

  const fields = await request('/field');
  const epicLinkField = (fields || []).find((f) => /epic link/i.test(f.name));
  if (!epicLinkField) return [];

  const result = await searchByJql(`"${epicLinkField.id}" = ${epicKey}`);
  return (result.issues || []).map(mapIssueSummary);
}

/**
 * Recursively resolve an issue's hierarchy (Epic -> Story/Task, one level
 * of children only — Jira doesn't have ADO's generic multi-level
 * parent/child tree outside of Epic->children).
 */
async function getIssueHierarchy(key, { maxDepth = 2 } = {}) {
  const issue = await getIssue(key, { fields: 'summary,status,issuetype' });
  const node = {
    key: issue.key,
    type: issue.fields.issuetype && issue.fields.issuetype.name,
    title: issue.fields.summary,
    status: issue.fields.status && issue.fields.status.name,
    children: [],
  };
  if (maxDepth <= 1) return node;
  if (node.type && node.type.toLowerCase() === 'epic') {
    const children = await getEpicChildren(key);
    node.children = children.map((c) => ({ key: c.key, type: c.type, title: c.title, status: c.status, children: [] }));
  }
  return node;
}

/** Find the Agile board(s) for the configured project. */
async function getBoardsForProject(project) {
  const cfg = getConfig();
  const result = await agileRequest(`/board?projectKeyOrId=${encodeURIComponent(project || cfg.project)}`);
  return (result.values || []).map((b) => ({ id: b.id, name: b.name, type: b.type }));
}

/** Find the active sprint for a board. */
async function getActiveSprintForBoard(boardId) {
  const result = await agileRequest(`/board/${boardId}/sprint?state=active`);
  const sprints = result.values || [];
  return sprints.length ? sprints[0] : null;
}

/**
 * List every issue in the current (or a named) sprint for the configured
 * project's default board.
 * @param {{boardName?: string, sprintName?: string}} [opts]
 */
async function getSprintItems({ boardName, sprintName } = {}) {
  const cfg = getConfig();
  const boards = await getBoardsForProject(cfg.project);
  if (!boards.length) {
    throw new Error(`[Zerovity] No Agile board found for project "${cfg.project}".`);
  }
  const board = boardName ? boards.find((b) => b.name === boardName) || boards[0] : boards[0];

  let sprint;
  if (sprintName) {
    const allSprints = await agileRequest(`/board/${board.id}/sprint`);
    sprint = (allSprints.values || []).find((s) => s.name === sprintName);
    if (!sprint) throw new Error(`[Zerovity] Sprint "${sprintName}" not found on board "${board.name}".`);
  } else {
    sprint = await getActiveSprintForBoard(board.id);
    if (!sprint) throw new Error(`[Zerovity] No active sprint found on board "${board.name}".`);
  }

  const issuesResult = await agileRequest(`/sprint/${sprint.id}/issue?fields=summary,status,issuetype,priority,parent`);
  const items = (issuesResult.issues || []).map(mapIssueSummary);
  return { board: board.name, sprint: sprint.name, items };
}

module.exports = {
  getConfig,
  request,
  agileRequest,
  getIssue,
  searchByJql,
  getMyAssignedItems,
  addComment,
  getAvailableTransitions,
  transitionIssue,
  whoAmI,
  getEpicChildren,
  getIssueHierarchy,
  getBoardsForProject,
  getActiveSprintForBoard,
  getSprintItems,
  listProjects,
  textToAdf,
};
