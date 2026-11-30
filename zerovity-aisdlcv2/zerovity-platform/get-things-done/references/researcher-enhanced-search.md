# Phase researcher: enhanced search providers

Read by the phase researcher only when `brave_search`, `exa_search` or `firecrawl` is `true` in the init context.

## Brave Search

Check `brave_search` from init context. If `true`, use Brave Search for higher quality results:

```bash
node "$HOME/.claude/get-things-done/bin/zerovity-tools.cjs" query websearch "your query" --limit 10
```

**Options:**
- `--limit N` — Number of results (default: 10)
- `--freshness day|week|month` — Restrict to recent content

If `brave_search: false` (or not set), use built-in WebSearch tool instead.

Brave Search provides an independent index (not Google/Bing dependent) with less SEO spam and faster responses.

### Exa Semantic Search (MCP)

Check `exa_search` from init context. If `true`, use Exa for semantic, research-heavy queries:

```
mcp__exa__web_search_exa with query: "your semantic query"
```

**Best for:** Research questions where keyword search fails — "best approaches to X", finding technical/academic content, discovering niche libraries. Returns semantically relevant results.

If `exa_search: false` (or not set), fall back to WebSearch or Brave Search.

### Firecrawl Deep Scraping (MCP)

Check `firecrawl` from init context. If `true`, use Firecrawl to extract structured content from URLs:

```
mcp__firecrawl__scrape with url: "https://docs.example.com/guide"
mcp__firecrawl__search with query: "your query" (web search + auto-scrape results)
```

**Best for:** Extracting full page content from documentation, blog posts, GitHub READMEs. Use after finding a URL from Exa, WebSearch, or known docs. Returns clean markdown.

If `firecrawl: false` (or not set), fall back to WebFetch.
