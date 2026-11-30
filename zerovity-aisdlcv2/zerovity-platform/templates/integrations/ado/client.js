'use strict';

/**
 * Zerovity — Azure DevOps (ADO) REST client
 * ------------------------------------------
 * Zero-dependency HTTP client for Azure DevOps Work Item Tracking (WIT) REST
 * API. Uses Node's global `fetch` (Node 18+) — no npm dependency required,
 * consistent with the rest of the Zerovity runtime.
 *
 * NOTE on API versioning: the user-facing request that produced this file
 * asked for "REST API v3", but Azure DevOps does not version its REST API
 * that way — Jira Cloud does (api/3). Azure DevOps versions endpoints as
 * `api-version=7.1` (current stable at the time this was written). This
 * client targets that scheme and exposes ZEROVITY_ADO_API_VERSION so a
 * project can pin a different version without code changes.
 *
 * Auth: Personal Access Token (PAT) via HTTP Basic (username empty, password
 * = PAT), per Microsoft's documented pattern for ADO REST calls.
 *
 * Required configuration (via real environment variables, OR via a
 * project-root `.env.zerovity` file written by `scripts/ado-setup.js` —
 * real env vars always take precedence, so CI secret injection still wins):
 *   ZEROVITY_ADO_ORG_URL      e.g. https://dev.azure.com/my-org
 *   ZEROVITY_ADO_PROJECT      e.g. "My Project"
 *   ZEROVITY_ADO_PAT          Personal Access Token (Work Items: Read & Write scope)
 * Optional:
 *   ZEROVITY_ADO_API_VERSION  default "7.1"
 */

const { loadEnvFileOnce } = require('./env-file');

const DEFAULT_API_VERSION = '7.1';
const COMMENTS_API_VERSION = '7.1-preview.4';

/** @returns {{orgUrl: string, project: string, pat: string, apiVersion: string}} */
function getConfig() {
  loadEnvFileOnce(); // fills gaps from .env.zerovity; never overrides real env vars
  const orgUrl = process.env.ZEROVITY_ADO_ORG_URL;
  const project = process.env.ZEROVITY_ADO_PROJECT;
  const pat = process.env.ZEROVITY_ADO_PAT;
  const apiVersion = process.env.ZEROVITY_ADO_API_VERSION || DEFAULT_API_VERSION;

  const missing = [];
  if (!orgUrl) missing.push('ZEROVITY_ADO_ORG_URL');
  if (!project) missing.push('ZEROVITY_ADO_PROJECT');
  if (!pat) missing.push('ZEROVITY_ADO_PAT');
  if (missing.length) {
    throw new Error(
      `[Zerovity] Missing required Azure DevOps env var(s): ${missing.join(', ')}. ` +
        `Run /zerovity:ado-setup for setup instructions.`
    );
  }

  return { orgUrl: orgUrl.replace(/\/+$/, ''), project, pat, apiVersion };
}

function authHeader(pat) {
  return 'Basic ' + Buffer.from(':' + pat).toString('base64');
}

/**
 * Low-level request helper. `pathAndQuery` starts with "/" and is relative
 * to the org URL (it should include the project segment when needed).
 */
async function request(pathAndQuery, { method = 'GET', body, apiVersionOverride, contentType } = {}) {
  const cfg = getConfig();
  const sep = pathAndQuery.includes('?') ? '&' : '?';
  const url = `${cfg.orgUrl}${pathAndQuery}${sep}api-version=${apiVersionOverride || cfg.apiVersion}`;

  const headers = {
    Authorization: authHeader(cfg.pat),
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = contentType || (method === 'PATCH' ? 'application/json-patch+json' : 'application/json');
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error(`[Zerovity] Azure DevOps request failed (network error) — ${method} ${pathAndQuery}: ${err.message}`);
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg = (json && (json.message || json.Message)) || res.statusText || 'Unknown error';
    throw new Error(`[Zerovity] Azure DevOps API error ${res.status} — ${method} ${pathAndQuery}: ${msg}`);
  }
  return json;
}

/** Fetch a single work item (epic, user story, task, bug, ...) by id. */
async function getWorkItem(id, { expand = 'all' } = {}) {
  const cfg = getConfig();
  return request(`/${encodeURIComponent(cfg.project)}/_apis/wit/workitems/${id}?$expand=${expand}`);
}

/** Fetch multiple work items by id in one call (ADO caps this at 200 ids). */
async function getWorkItemsBatch(ids, { expand = 'all' } = {}) {
  const cfg = getConfig();
  if (!ids || !ids.length) return { count: 0, value: [] };
  return request(`/${encodeURIComponent(cfg.project)}/_apis/wit/workitems?ids=${ids.join(',')}&$expand=${expand}`);
}

/** Run a WIQL query. Returns { workItems: [{id, url}], ... } — no full fields. */
async function queryByWiql(wiql) {
  const cfg = getConfig();
  return request(`/${encodeURIComponent(cfg.project)}/_apis/wit/wiql`, {
    method: 'POST',
    body: { query: wiql },
  });
}

/**
 * Convenience: work items of a given type assigned to the current PAT's
 * identity, in the given states, newest-priority first. Runs a WIQL query
 * then hydrates the results via a batch fetch (WIQL alone returns ids only).
 */
async function getMyAssignedItems({ workItemType = 'User Story', states = ['New', 'Approved', 'Committed'] } = {}) {
  const stateClause = states.map((s) => `[System.State] = '${s.replace(/'/g, "''")}'`).join(' OR ');
  const wiql =
    `SELECT [System.Id], [System.Title], [System.State] FROM WorkItems ` +
    `WHERE [System.WorkItemType] = '${workItemType.replace(/'/g, "''")}' ` +
    `AND [System.AssignedTo] = @Me AND (${stateClause}) ` +
    `ORDER BY [Microsoft.VSTS.Common.Priority] ASC, [System.ChangedDate] DESC`;

  const queryResult = await queryByWiql(wiql);
  const ids = (queryResult.workItems || []).map((w) => w.id);
  if (!ids.length) return [];

  const batch = await getWorkItemsBatch(ids);
  return (batch.value || []).map((wi) => ({
    id: wi.id,
    title: wi.fields['System.Title'],
    state: wi.fields['System.State'],
    type: wi.fields['System.WorkItemType'],
    priority: wi.fields['Microsoft.VSTS.Common.Priority'],
    url: wi._links && wi._links.html ? wi._links.html.href : undefined,
    raw: wi,
  }));
}

/** Append a discussion comment to a work item. */
async function addComment(id, text) {
  const cfg = getConfig();
  return request(`/${encodeURIComponent(cfg.project)}/_apis/wit/workItems/${id}/comments`, {
    method: 'POST',
    body: { text },
    apiVersionOverride: COMMENTS_API_VERSION,
  });
}

/**
 * Update arbitrary fields on a work item via JSON Patch.
 * @param {number|string} id
 * @param {Array<{field: string, value: any, op?: string}>} fieldOps
 */
async function updateFields(id, fieldOps) {
  const cfg = getConfig();
  const body = fieldOps.map((fo) => ({
    op: fo.op || 'add',
    path: `/fields/${fo.field}`,
    value: fo.value,
  }));
  return request(`/${encodeURIComponent(cfg.project)}/_apis/wit/workitems/${id}`, {
    method: 'PATCH',
    body,
  });
}

/** Move a work item to a new System.State. */
async function transitionState(id, newState, { reason } = {}) {
  const ops = [{ field: 'System.State', value: newState }];
  if (reason) ops.push({ field: 'System.Reason', value: reason });
  return updateFields(id, ops);
}

function extractIdFromWorkItemUrl(url) {
  const m = /\/workItems\/(\d+)$/i.exec(url || '');
  return m ? Number(m[1]) : null;
}

/**
 * Recursively resolve a work item's hierarchy following
 * `System.LinkTypes.Hierarchy-Forward` relations (parent -> children),
 * i.e. Epic -> Feature -> User Story in a standard ADO process.
 * @param {number|string} id
 * @param {{maxDepth?: number}} [opts] maxDepth counts levels including the
 *   root (default 3: root + 2 levels of children, e.g. Epic/Feature/Story).
 */
async function getWorkItemHierarchy(id, { maxDepth = 3 } = {}) {
  const root = await getWorkItem(id, { expand: 'all' });
  return buildHierarchyNode(root, 0, maxDepth);
}

async function buildHierarchyNode(item, depth, maxDepth) {
  const node = {
    id: item.id,
    type: item.fields['System.WorkItemType'],
    title: item.fields['System.Title'],
    state: item.fields['System.State'],
    children: [],
  };
  if (depth >= maxDepth - 1) return node;

  const childIds = (item.relations || [])
    .filter((r) => r.rel === 'System.LinkTypes.Hierarchy-Forward')
    .map((r) => extractIdFromWorkItemUrl(r.url))
    .filter((v) => v !== null);
  if (!childIds.length) return node;

  const batch = await getWorkItemsBatch(childIds, { expand: 'all' });
  for (const child of batch.value || []) {
    node.children.push(await buildHierarchyNode(child, depth + 1, maxDepth));
  }
  return node;
}

/**
 * Resolve the current (or an explicit) iteration path for a team, then
 * return every work item (any type/level) scheduled into it.
 * @param {{team?: string, iterationPath?: string}} [opts]
 */
async function getSprintItems({ team, iterationPath } = {}) {
  let resolvedPath = iterationPath;
  if (!resolvedPath) {
    resolvedPath = await getCurrentIterationPath({ team });
    if (!resolvedPath) {
      throw new Error(
        '[Zerovity] No current iteration found for this team — pass an explicit iteration path via --iteration.'
      );
    }
  }

  const escaped = resolvedPath.replace(/'/g, "''");
  const wiql =
    `SELECT [System.Id], [System.Title], [System.State], [System.WorkItemType] FROM WorkItems ` +
    `WHERE [System.IterationPath] = '${escaped}' ` +
    `ORDER BY [Microsoft.VSTS.Common.Priority] ASC`;

  const queryResult = await queryByWiql(wiql);
  const ids = (queryResult.workItems || []).map((w) => w.id);
  if (!ids.length) return { iterationPath: resolvedPath, items: [] };

  const batch = await getWorkItemsBatch(ids);
  const items = (batch.value || []).map((wi) => ({
    id: wi.id,
    title: wi.fields['System.Title'],
    state: wi.fields['System.State'],
    type: wi.fields['System.WorkItemType'],
  }));
  return { iterationPath: resolvedPath, items };
}

/** Resolve a team's `@CurrentIteration` path (e.g. "MyProject\Sprint 3"). */
async function getCurrentIterationPath({ team } = {}) {
  const cfg = getConfig();
  const teamSegment = team ? `/${encodeURIComponent(team)}` : '';
  const result = await request(
    `/${encodeURIComponent(cfg.project)}${teamSegment}/_apis/work/teamsettings/iterations?$timeframe=current`
  );
  const iterations = result.value || [];
  return iterations.length ? iterations[0].path : null;
}

/**
 * Look up an Azure Repos Git repository by name or id, within the
 * configured project. Distinct from the Work Item Tracking API above —
 * this is the Git REST surface (`_apis/git/...`), used for PR creation
 * when the project's code lives in Azure Repos rather than GitHub.
 */
async function getRepository(nameOrId) {
  const cfg = getConfig();
  return request(`/${encodeURIComponent(cfg.project)}/_apis/git/repositories/${encodeURIComponent(nameOrId)}`);
}

/**
 * Create a pull request in an Azure Repos Git repository.
 * @param {{repository: string, sourceBranch: string, targetBranch: string, title: string, description: string}} opts
 *   `sourceBranch`/`targetBranch` are short names (e.g. "feature/ADO-123"), not full refs.
 */
async function createPullRequest({ repository, sourceBranch, targetBranch, title, description }) {
  const cfg = getConfig();
  const repo = await getRepository(repository);
  const body = {
    sourceRefName: `refs/heads/${sourceBranch}`,
    targetRefName: `refs/heads/${targetBranch}`,
    title,
    description,
  };
  return request(`/${encodeURIComponent(cfg.project)}/_apis/git/repositories/${repo.id}/pullrequests`, {
    method: 'POST',
    body,
  });
}

/** List the valid System.State values for a work item type, per the project's process. */
async function getValidStates(workItemType = 'User Story') {
  const cfg = getConfig();
  const result = await request(
    `/${encodeURIComponent(cfg.project)}/_apis/wit/workitemtypes/${encodeURIComponent(workItemType)}/states`
  );
  return (result.value || []).map((s) => ({ name: s.name, category: s.category }));
}

/** Identity of the PAT owner — used to sanity-check config and for @Me queries context. */
async function whoAmI() {
  const cfg = getConfig();
  // Profile API lives under vssps.dev.azure.com, not the org's dev.azure.com host.
  const profileHost = cfg.orgUrl.replace('https://dev.azure.com', 'https://app.vssps.visualstudio.com');
  const url = `${profileHost}/_apis/profile/profiles/me?api-version=${cfg.apiVersion}`;
  const res = await fetch(url, { headers: { Authorization: authHeader(cfg.pat), Accept: 'application/json' } });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`[Zerovity] Azure DevOps whoami failed ${res.status}: ${json.message || res.statusText}`);
  }
  return { id: json.id, displayName: json.displayName, emailAddress: json.emailAddress };
}

module.exports = {
  getConfig,
  request,
  getWorkItem,
  getWorkItemsBatch,
  queryByWiql,
  getMyAssignedItems,
  addComment,
  updateFields,
  transitionState,
  getValidStates,
  whoAmI,
  getWorkItemHierarchy,
  getSprintItems,
  getCurrentIterationPath,
  getRepository,
  createPullRequest,
};
