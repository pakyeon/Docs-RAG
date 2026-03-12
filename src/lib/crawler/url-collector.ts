/**
 * URL Collector — 3-tier URL collection strategy
 * Priority: 1. sitemap.xml → 2. <nav> links → 3. BFS crawling
 */

export interface CrawlConfig {
  startUrl: string;
  maxPages: number;
  maxDepth: number;
  rateLimit: number;          // ms between requests
  excludePatterns: string[];  // regex patterns to exclude
  includePaths?: string[];    // path prefixes to include (e.g., ["/docs/", "/api/"])
}

export const DEFAULT_CRAWL_CONFIG: Omit<CrawlConfig, 'startUrl'> = {
  maxPages: 500,
  maxDepth: 5,
  rateLimit: 200,
  excludePatterns: [
    '/blog/',
    '/forum/',
    '/community/',
    '/changelog/',
    '/releases/',
    '/discussions/',
    '/issues/',
    '/pull/',
    '/search',
    '/login',
    '/signup',
    '/auth/',
    '/api/',          // API endpoints (not docs)
    '\\?',           // query strings
    '#',             // anchors
    '\\.pdf$',
    '\\.zip$',
    '\\.png$',
    '\\.jpg$',
    '\\.gif$',
    '\\.svg$',
  ],
};

export interface CollectUrlsResult {
  urls: string[];
  method: 'sitemap' | 'nav' | 'bfs' | 'mixed';
}

/**
 * Collect documentation URLs from a given start URL.
 * Uses 3-tier strategy: sitemap → nav links → BFS crawling.
 */
export async function collectUrls(
  config: CrawlConfig,
  onProgress?: (msg: string, current: number, total: number) => void,
): Promise<CollectUrlsResult> {
  const baseUrl = new URL(config.startUrl);
  const domain = baseUrl.origin;
  const visited = new Set<string>();
  const collected: string[] = [];

  // Always include the start URL
  collected.push(normalizeUrl(config.startUrl));
  visited.add(normalizeUrl(config.startUrl));

  // ─── Tier 1: Sitemap ───
  onProgress?.('Checking sitemap.xml...', 0, config.maxPages);
  const sitemapUrls = await trySitemap(domain, config);
  if (sitemapUrls.length > 0) {
    for (const url of sitemapUrls) {
      const normalized = normalizeUrl(url);
      if (
        !visited.has(normalized) &&
        !isExcluded(normalized, config.excludePatterns) &&
        isInScope(normalized, config.includePaths)
      ) {
        visited.add(normalized);
        collected.push(normalized);
        if (collected.length >= config.maxPages) break;
      }
    }
    onProgress?.(`Found ${sitemapUrls.length} URLs from sitemap`, collected.length, config.maxPages);
  }

  // ─── Tier 2: Nav Links (via Content Script) ───
  // Nav links will be injected externally via addNavLinks()

  // ─── Tier 3: BFS Crawling ───
  if (collected.length < config.maxPages) {
    onProgress?.('BFS crawling for more URLs...', collected.length, config.maxPages);
    await bfsCrawl(collected, visited, config, domain, onProgress);
  }

  return {
    urls: collected.slice(0, config.maxPages),
    method: sitemapUrls.length > 0 ? 'sitemap' : 'bfs',
  };
}

/**
 * Add URLs from <nav> links (collected by content script).
 * Call this to merge nav links into the collection.
 */
export function mergeNavLinks(
  navLinks: string[],
  collected: string[],
  visited: Set<string>,
  config: CrawlConfig,
): void {
  for (const url of navLinks) {
    const normalized = normalizeUrl(url);
    if (
      !visited.has(normalized) &&
      !isExcluded(normalized, config.excludePatterns) &&
      collected.length < config.maxPages
    ) {
      visited.add(normalized);
      collected.push(normalized);
    }
  }
}

// ─── Sitemap Parser ──────────────────────────────

async function trySitemap(domain: string, config: CrawlConfig): Promise<string[]> {
  const sitemapUrls = [
    `${domain}/sitemap.xml`,
    `${domain}/sitemap_index.xml`,
    `${domain}/sitemap-0.xml`,
  ];

  for (const sitemapUrl of sitemapUrls) {
    try {
      const response = await fetch(sitemapUrl);
      if (!response.ok) continue;

      const text = await response.text();
      const urls = parseSitemap(text, domain, config);
      if (urls.length > 0) return urls;
    } catch {
      continue;
    }
  }

  return [];
}

function parseSitemap(xml: string, domain: string, config: CrawlConfig): string[] {
  const urls: string[] = [];
  // Simple regex-based XML parsing (avoids DOMParser dependency in SW)
  const locRegex = /<loc>\s*(.*?)\s*<\/loc>/g;
  let match;

  while ((match = locRegex.exec(xml)) !== null) {
    const url = match[1].trim();
    if (url.startsWith(domain) && !isExcluded(url, config.excludePatterns)) {
      urls.push(url);
    }
  }

  // Check for nested sitemaps (sitemap index)
  const sitemapRegex = /<sitemap>\s*<loc>\s*(.*?)\s*<\/loc>/g;
  const nestedSitemaps: string[] = [];
  while ((match = sitemapRegex.exec(xml)) !== null) {
    nestedSitemaps.push(match[1].trim());
  }

  // Note: nested sitemaps would need additional fetching
  // For MVP, we only handle direct URL lists
  if (nestedSitemaps.length > 0 && urls.length === 0) {
    console.log(`[URL Collector] Found ${nestedSitemaps.length} nested sitemaps (not yet supported)`);
  }

  return urls;
}

// ─── BFS Crawling ────────────────────────────────

async function bfsCrawl(
  collected: string[],
  visited: Set<string>,
  config: CrawlConfig,
  domain: string,
  onProgress?: (msg: string, current: number, total: number) => void,
): Promise<void> {
  const queue = [...collected]; // Start BFS from already collected URLs
  let depth = 0;

  while (queue.length > 0 && collected.length < config.maxPages && depth < config.maxDepth) {
    const batch = queue.splice(0, Math.min(queue.length, 10));
    depth++;

    for (const url of batch) {
      if (collected.length >= config.maxPages) break;

      try {
        await sleep(config.rateLimit);
        const response = await fetch(url);
        if (!response.ok) continue;

        const html = await response.text();
        const links = extractLinks(html, url, domain);

        for (const link of links) {
          const normalized = normalizeUrl(link);
          if (
            !visited.has(normalized) &&
            !isExcluded(normalized, config.excludePatterns) &&
            isInScope(normalized, config.includePaths) &&
            normalized.startsWith(domain) &&
            collected.length < config.maxPages
          ) {
            visited.add(normalized);
            collected.push(normalized);
            queue.push(normalized);
          }
        }

        onProgress?.(`Crawling... (depth ${depth})`, collected.length, config.maxPages);
      } catch {
        // Skip failed URLs
        continue;
      }
    }
  }
}

/** Extract all links from HTML string using current page URL as base */
function extractLinks(html: string, baseUrl: string, allowedDomain: string): string[] {
  const links: string[] = [];
  const hrefRegex = /href=["'](.*?)["']/g;
  let match;

  while ((match = hrefRegex.exec(html)) !== null) {
    const href = match[1];
    try {
      const url = new URL(href, baseUrl);
      // Ensure we stay on the same domain
      if (url.origin === allowedDomain) {
        links.push(url.href);
      }
    } catch {
      // Skip invalid URLs
    }
  }

  return links;
}

// ─── Helpers ─────────────────────────────────────

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    // Remove trailing slash, hash, and common query params
    u.hash = '';
    u.search = '';
    let path = u.pathname;
    if (path.endsWith('/') && path !== '/') {
      path = path.slice(0, -1);
    }
    return `${u.origin}${path}`;
  } catch {
    return url;
  }
}

function isExcluded(url: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    try {
      return new RegExp(pattern).test(url);
    } catch {
      return url.includes(pattern);
    }
  });
}

/**
 * Check if a URL is within the allowed scope (path prefixes).
 * Returns true if no includePaths are specified (no restriction).
 */
function isInScope(url: string, includePaths?: string[]): boolean {
  if (!includePaths || includePaths.length === 0) return true;

  try {
    const parsed = new URL(url);
    return includePaths.some((prefix) => parsed.pathname.startsWith(prefix));
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
