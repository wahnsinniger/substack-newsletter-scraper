# Substack Newsletter & Posts Scraper API (Zero-Browser, MCP-Ready)

Extract structured articles, engagement metrics (likes, comments, restacks), paywall flags, authors, word counts, and **clean full plain text for free public posts** from any Substack publication (both `*.substack.com` and custom-domain publications) in seconds—with **zero browser overhead** (`<256 MB` RAM).

Built for **AI/RAG knowledge bases, newsletter intelligence, content research, n8n/Make automations, and MCP agents (`mcp.apify.com`)**.

---

## What It Extracts Per Post

- **Metadata**: `publication`, `postId`, `slug`, `title`, `subtitle`, `url`, `publishedAt`, `author`, `type`, `coverImage`
- **Engagement Metrics**: `likesCount`, `commentsCount`, `restacksCount`, `wordCount`
- **Access & Content**: `audience` (`everyone` / `only_paid`), `isPaywalled`, `excerpt`, and optional cleaned `bodyText` for free public posts via the publication's public RSS feed (respects paywalls; never bypasses paid content)

---

## Transparent Pay-Per-Event Pricing ($0 Start Fee)

- **Zero start fee**: No upfront `apify-actor-start` fee.
- **Zero-result protection**: If 0 posts match your filters, you pay **`$0.00`**.
- **Single event (`substack-post`)** with Apify Store Discounts:
  - Free plan: `$1.50 / 1,000` posts (`$0.0015` each)
  - Starter plan: `$1.35 / 1,000`
  - Scale plan: `$1.20 / 1,000`
  - Business plan: `$1.05 / 1,000`

---

## Works Natively with MCP & n8n

- **Apify MCP (`https://mcp.apify.com`)**: Typed `input_schema.json`, `output_schema.json`, and `dataset_schema.json` `fields`.
- **Local Stdio MCP Server**: Run `npm run mcp` to expose `scrape_substack_posts` over JSON-RPC 2.0.
