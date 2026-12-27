import dns from "node:dns/promises";
import net from "node:net";

const USER_AGENT = "SubstackNewsletterScraper/0.1 (+https://apify.com/wahnsinniger/substack-newsletter-scraper)";

export function normalizePublicationUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!s.includes(".")) {
      s = `https://${s.replace(/^@/, "")}.substack.com`;
    } else {
      s = `https://${s}`;
    }
  }
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.protocol}//${u.hostname.toLowerCase()}`;
  } catch {
    return null;
  }
}

function isPrivateIp(ip) {
  if (!ip) return true;
  const s = ip.toLowerCase().replace(/^::ffff:/, "");
  const v = net.isIP(s);
  if (v === 4) {
    const [a, b] = s.split(".").map((n) => Number.parseInt(n, 10));
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (v === 6) return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe8");
  return true;
}

async function isSafeHost(hostname, lookupImpl = dns.lookup) {
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return false;
  }
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  try {
    const recs = await lookupImpl(hostname, { all: true });
    return Array.isArray(recs) && recs.length > 0 && recs.every((r) => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}

export function stripHtml(raw) {
  return String(raw || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseRssFullTextMap(xml) {
  const byUrl = new Map();
  const bySlug = new Map();
  for (const m of String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const contentMatch = block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)
      || block.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    if (!linkMatch || !contentMatch) continue;
    const link = stripHtml(linkMatch[1]).replace(/\/+$/, "");
    const bodyText = stripHtml(contentMatch[1]).slice(0, 25000);
    if (!bodyText) continue;
    byUrl.set(link, bodyText);
    const slugMatch = link.match(/\/p\/([^/?#]+)/);
    if (slugMatch) bySlug.set(slugMatch[1], bodyText);
  }
  return { byUrl, bySlug };
}

export function normalizeArchivePost(raw, pubHost, rssMaps = null) {
  const slug = String(raw.slug || "").trim();
  const url = String(raw.canonical_url || (slug ? `https://${pubHost}/p/${slug}` : "")).trim();
  const audience = String(raw.audience || "everyone").toLowerCase();
  const isPaywalled = audience === "only_paid" || audience === "founding" || Boolean(raw.is_paywalled);
  const bylines = Array.isArray(raw.publishedBylines) ? raw.publishedBylines : [];
  const author = bylines.map((b) => b?.name).filter(Boolean).join(", ") || String(raw.author || "").trim();
  const cleanUrl = url.replace(/\/+$/, "");
  const bodyText =
    rssMaps && !isPaywalled
      ? rssMaps.byUrl.get(cleanUrl) || (slug ? rssMaps.bySlug.get(slug) : null) || null
      : null;

  return {
    publication: pubHost,
    postId: raw.id ?? null,
    slug,
    title: String(raw.title || "").trim(),
    subtitle: String(raw.subtitle || "").trim(),
    url,
    publishedAt: raw.post_date ? new Date(raw.post_date).toISOString() : "",
    author,
    type: String(raw.type || "newsletter"),
    audience,
    isPaywalled,
    likesCount: Number.isFinite(Number(raw.reaction_count)) ? Number(raw.reaction_count) : null,
    commentsCount: Number.isFinite(Number(raw.comment_count)) ? Number(raw.comment_count) : null,
    restacksCount: Number.isFinite(Number(raw.restacks)) ? Number(raw.restacks) : null,
    wordCount: Number.isFinite(Number(raw.wordcount)) ? Number(raw.wordcount) : null,
    excerpt: String(raw.truncated_body_text || raw.description || raw.subtitle || "").trim().slice(0, 420),
    bodyText,
    coverImage: raw.cover_image || null,
  };
}

export async function scrapeSinglePublication(rawPub, options = {}) {
  const {
    sort = "new",
    maxPostsPerPublication = 15,
    audienceFilter = "all",
    includeFreeFullText = true,
    keywords = [],
    fetchImpl = globalThis.fetch,
    lookupImpl,
  } = options;

  const baseUrl = normalizePublicationUrl(rawPub);
  if (!baseUrl) {
    return { publication: String(rawPub), posts: [], error: "invalid_publication_url" };
  }
  const pubHost = new URL(baseUrl).hostname;
  if (!(await isSafeHost(pubHost, lookupImpl))) {
    return { publication: pubHost, posts: [], error: "ssrf_blocked" };
  }

  let rssMaps = null;
  if (includeFreeFullText) {
    try {
      const r = await fetchImpl(`${baseUrl}/feed`, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, */*" },
        signal: AbortSignal.timeout(9000),
      });
      if (r.ok) {
        const xml = await r.text();
        rssMaps = parseRssFullTextMap(xml);
      }
    } catch {
      rssMaps = null;
    }
  }

  const collected = [];
  const pageSize = 12;
  let offset = 0;
  let pagesFetched = 0;
  const maxPages = Math.min(20, Math.ceil((maxPostsPerPublication * 2) / pageSize) + 1);
  let lastError = "";

  while (collected.length < maxPostsPerPublication && pagesFetched < maxPages) {
    // Substack rejects offset=0 on /api/v1/archive; omit offset on the first page.
    const qs = new URLSearchParams({ sort: sort === "top" ? "top" : "new", limit: String(pageSize) });
    if (offset > 0) qs.set("offset", String(offset));
    const apiUrl = `${baseUrl}/api/v1/archive?${qs.toString()}`;

    try {
      const resp = await fetchImpl(apiUrl, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        lastError = `http_${resp.status}`;
        break;
      }
      const data = await resp.json();
      const rawPosts = Array.isArray(data) ? data : Array.isArray(data?.posts) ? data.posts : [];
      if (rawPosts.length === 0) break;

      for (const rp of rawPosts) {
        const post = normalizeArchivePost(rp, pubHost, rssMaps);
        if (!post.title || !post.url) continue;
        if (audienceFilter === "free_only" && post.isPaywalled) continue;
        if (audienceFilter === "paid_only" && !post.isPaywalled) continue;
        if (keywords.length > 0) {
          const hay = `${post.title} ${post.subtitle} ${post.excerpt}`.toLowerCase();
          if (!keywords.some((kw) => hay.includes(kw))) continue;
        }
        collected.push(post);
        if (collected.length >= maxPostsPerPublication) break;
      }

      if (rawPosts.length < pageSize) break;
      offset += rawPosts.length;
      pagesFetched += 1;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      break;
    }
  }

  return { publication: pubHost, posts: collected, error: collected.length === 0 ? lastError : "" };
}

export async function runSubstackPipeline(input = {}, deps = {}) {
  const publications =
    Array.isArray(input.publications) && input.publications.length > 0
      ? input.publications
      : ["https://newsletter.pragmaticengineer.com", "https://www.lennysnewsletter.com"];

  const keywords = Array.isArray(input.keywords)
    ? input.keywords.map((k) => String(k || "").trim().toLowerCase()).filter(Boolean)
    : [];

  const results = await Promise.all(
    publications.map((pub) =>
      scrapeSinglePublication(pub, {
        sort: input.sort || "new",
        maxPostsPerPublication: Math.max(1, Math.min(200, Number(input.maxPostsPerPublication) || 15)),
        audienceFilter: input.audienceFilter || "all",
        includeFreeFullText: input.includeFreeFullText !== false,
        keywords,
        fetchImpl: deps.fetchImpl || globalThis.fetch,
        lookupImpl: deps.lookupImpl,
      }),
    ),
  );

  const seenUrls = new Set();
  const items = [];
  const perPublication = {};
  const errors = [];

  for (const res of results) {
    perPublication[res.publication] = res.posts.length;
    if (res.error) errors.push({ publication: res.publication, error: res.error });
    for (const post of res.posts) {
      if (seenUrls.has(post.url)) continue;
      seenUrls.add(post.url);
      items.push(post);
    }
  }

  return {
    items,
    stats: {
      publicationsRequested: publications.length,
      perPublication,
      deliveredCount: items.length,
      errors,
    },
  };
}
