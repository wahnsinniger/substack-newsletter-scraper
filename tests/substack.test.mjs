import assert from "node:assert/strict";
import test from "node:test";
import { normalizePublicationUrl, parseRssFullTextMap } from "../src/engine.mjs";
import { runActor } from "../src/main.mjs";
import { handleMcpRequest } from "../src/mcp-server.mjs";

test("normalizePublicationUrl supports slugs, substack subdomains, and custom domains", () => {
  assert.equal(normalizePublicationUrl("platformer"), "https://platformer.substack.com");
  assert.equal(normalizePublicationUrl("https://www.lennysnewsletter.com/archive"), "https://www.lennysnewsletter.com");
  assert.equal(normalizePublicationUrl("newsletter.pragmaticengineer.com"), "https://newsletter.pragmaticengineer.com");
});

test("parseRssFullTextMap extracts cleaned full text by canonical URL and slug", () => {
  const xml = `
    <rss><channel><item>
      <link>https://example.substack.com/p/hello-world</link>
      <content:encoded><![CDATA[<p>Hello <b>RAG</b> pipeline!</p>]]></content:encoded>
    </item></channel></rss>
  `;
  const maps = parseRssFullTextMap(xml);
  assert.equal(maps.bySlug.get("hello-world"), "Hello RAG pipeline!");
});

test("runActor filters audience, attaches RSS body only to free posts, and enforces spending limits", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/feed")) {
      return {
        ok: true,
        status: 200,
        text: async () => `<rss><channel><item><link>https://demo.substack.com/p/free-post</link><content:encoded><![CDATA[<p>Full free body text</p>]]></content:encoded></item></channel></rss>`,
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        posts: [
          {
            id: 1,
            slug: "free-post",
            title: "Free AI Engineering Guide",
            subtitle: "Deep dive",
            canonical_url: "https://demo.substack.com/p/free-post",
            post_date: "2026-12-25T10:00:00Z",
            audience: "everyone",
            reaction_count: 120,
            comment_count: 15,
            restacks: 9,
            wordcount: 1800,
            publishedBylines: [{ name: "Alice" }],
          },
          {
            id: 2,
            slug: "paid-post",
            title: "Paid Only Analysis",
            canonical_url: "https://demo.substack.com/p/paid-post",
            post_date: "2026-12-24T10:00:00Z",
            audience: "only_paid",
            reaction_count: 45,
            comment_count: 4,
            restacks: 2,
            wordcount: 2500,
          },
        ],
      }),
    };
  };
  const mockLookup = async () => [{ address: "93.184.216.34", family: 4 }];

  const { summary, runtime } = await runActor({
    skipDiskWrite: true,
    maxChargedEvents: 1,
    input: { publications: ["demo"], audienceFilter: "all", includeFreeFullText: true },
    fetchImpl: mockFetch,
    lookupImpl: mockLookup,
  });

  assert.equal(summary.deliveredCount, 2);
  assert.equal(summary.pushedAndCharged, 1);
  assert.equal(runtime.getLocalState().pushed[0].bodyText, "Full free body text");
  assert.equal(runtime.getLocalState().pushed[0].isPaywalled, false);
});

test("MCP server exposes scrape_substack_posts", async () => {
  const resp = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(resp.result.tools[0].name, "scrape_substack_posts");
});
