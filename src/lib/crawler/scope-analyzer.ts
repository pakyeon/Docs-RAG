/**
 * Scope Analyzer — LLM-assisted crawling scope definition
 *
 * Analyzes a website's navigation structure and uses an LLM to classify
 * which path groups contain documentation content vs. non-docs (blog, community, etc.).
 *
 * Cost: ~$0.01 per analysis (single LLM call with ~3K input tokens).
 */
import { getModelConfig } from '../llm/model-config';
import type { ExtensionSettings } from '@/types';

export interface PathGroup {
  path: string;            // e.g., "/docs/", "/api-reference/"
  pageCount: number;       // number of links found under this path
  isDocumentation: boolean; // LLM-suggested: is this a docs section?
  label: string;           // human-readable label (e.g., "API Reference")
  sampleUrls: string[];    // sample URLs for display (max 3)
  urls: string[];          // all URLs belonging to this group
  description?: string;    // Extracted page description
}

export interface ScopeAnalysisResult {
  siteName: string;
  pathGroups: PathGroup[];
  totalLinks: number;
}

/**
 * Analyze a website to determine documentation scope.
 * 1. Fetch the page HTML
 * 2. Extract navigation links
 * 3. Group by path prefix
 * 4. Ask LLM to classify each group
 */
export async function analyzeScope(
  url: string,
  settings: ExtensionSettings,
  onProgress?: (msg: string) => void,
): Promise<ScopeAnalysisResult> {
  onProgress?.('Fetching page...');

  // Fetch the start URL
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }
  const html = await response.text();

  // Extract site name from <title>
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const siteName = titleMatch
    ? titleMatch[1].split(/[|–—]/)[0].trim()
    : new URL(url).hostname;

  onProgress?.('Extracting navigation links...');

  // Extract all internal links
  const baseUrl = new URL(url);
  const links = extractAllLinks(html, baseUrl);

  // Also try to fetch sitemap for more complete link discovery
  const sitemapLinks = await fetchSitemapLinks(baseUrl.origin);
  const allLinks = [...new Set([...links, ...sitemapLinks])];

  onProgress?.(`Found ${allLinks.length} links. Grouping by path...`);

  // Group links by path prefix
  const groups = groupByPathPrefix(allLinks, baseUrl);

  if (groups.length === 0) {
    // No meaningful groups — return the entire site as one group
    return {
      siteName,
      pathGroups: [{
        path: '/',
        pageCount: allLinks.length || 1,
        isDocumentation: true,
        label: 'Entire Site',
        sampleUrls: allLinks.slice(0, 3),
        urls: allLinks,
      }],
      totalLinks: allLinks.length,
    };
  }

  onProgress?.('Analyzing site structure with AI...');

  // Classify with LLM
  const classified = await classifyWithLLM(groups, url, siteName, settings);

  onProgress?.('Extracting path descriptions...');

  // Extract descriptions for each group by fetching one sample URL
  const finalGroups = await Promise.all(
    classified.map(async (group) => {
      try {
        if (group.sampleUrls.length > 0) {
          const res = await fetch(group.sampleUrls[0], { signal: AbortSignal.timeout(3000) });
          if (res.ok) {
            const html = await res.text();
            group.description = extractDescriptionFromHtml(html);
          } else {
            group.description = 'No description available.';
          }
        } else {
          group.description = 'No description available.';
        }
      } catch (e) {
        group.description = 'No description available.';
      }
      return group;
    })
  );

  return {
    siteName,
    pathGroups: finalGroups,
    totalLinks: allLinks.length,
  };
}

// ─── Scope Utilities ────────────────────────────

export function extractDescriptionFromHtml(html: string): string {
  // 1. Meta description
  const metaMatch = html.match(/<meta\s+(?:name|property)=["'](?:og:)?description["']\s+content=["']([^"']+)["']/i);
  if (metaMatch && metaMatch[1].trim()) return metaMatch[1].trim();
  
  // 2. First <p> tag
  const pMatch = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (pMatch) {
    const pText = pMatch[1].replace(/<[^>]+>/g, '').trim().replace(/\s+/g, ' ');
    if (pText.length > 5) return pText.length > 120 ? pText.slice(0, 120) + '...' : pText;
  }
  
  // 3. Title tag
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch && titleMatch[1].trim()) {
    const title = titleMatch[1].split(/[|–—]/)[0].trim();
    if (title.length > 0) return title;
  }
  
  // 4. Fallback
  return 'No description available.';
}

// ─── Link Extraction ─────────────────────────────

const NON_DOC_EXTENSIONS = [
  '.xml', '.css', '.js', '.json', '.woff', '.woff2', '.ttf', '.eot',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.avif',
  '.mp4', '.webm', '.mp3', '.wav',
  '.pdf', '.zip', '.tar', '.gz', '.dmg', '.exe',
  '.map', '.br',
];

function extractAllLinks(html: string, baseUrl: URL): string[] {
  const links: string[] = [];
  const hrefRegex = /href=["'](.*?)["']/g;
  let match;

  while ((match = hrefRegex.exec(html)) !== null) {
    const href = match[1];
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) {
      continue;
    }

    try {
      const resolved = new URL(href, baseUrl.href);
      // Only include same-origin links
      if (resolved.origin === baseUrl.origin) {
        // Normalize: remove hash, trailing slash variations
        resolved.hash = '';
        const normalized = resolved.href.replace(/\/index\.html$/, '/').replace(/\/$/, '');
        
        // Filter out non-doc files
        const lowerUrl = normalized.toLowerCase();
        if (NON_DOC_EXTENSIONS.some(ext => lowerUrl.endsWith(ext))) {
          continue;
        }

        links.push(normalized);
      }
    } catch {
      // Skip invalid URLs
    }
  }

  return [...new Set(links)];
}

async function fetchSitemapLinks(origin: string): Promise<string[]> {
  try {
    const response = await fetch(`${origin}/sitemap.xml`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return [];

    const xml = await response.text();
    const links: string[] = [];
    const locRegex = /<loc>(.*?)<\/loc>/gi;
    let match;

    while ((match = locRegex.exec(xml)) !== null) {
      const url = match[1].trim();
      const lowerUrl = url.toLowerCase();
      
      // Filter out non-doc files (including nested sitemap .xml files)
      if (NON_DOC_EXTENSIONS.some(ext => lowerUrl.endsWith(ext))) {
        continue;
      }
      
      links.push(url);
    }

    return links;
  } catch {
    return [];
  }
}

// ─── Path Grouping ───────────────────────────────

function groupByPathPrefix(links: string[], baseUrl: URL): PathGroup[] {
  const pathCounts = new Map<string, string[]>();

  for (const link of links) {
    try {
      const url = new URL(link);
      const pathParts = url.pathname.split('/').filter(Boolean);

      // Use first path segment as group key
      const prefix = pathParts.length > 0 ? `/${pathParts[0]}/` : '/';

      if (!pathCounts.has(prefix)) {
        pathCounts.set(prefix, []);
      }
      pathCounts.get(prefix)!.push(link);
    } catch {
      // Skip
    }
  }

  // Convert to PathGroup array, sorted by page count descending
  const groups: PathGroup[] = [];
  for (const [path, urls] of pathCounts) {
    groups.push({
      path,
      pageCount: urls.length,
      isDocumentation: false, // Will be set by LLM
      label: path.replace(/\//g, '').replace(/-/g, ' ') || 'Root',
      sampleUrls: urls.slice(0, 3),
      urls,
    });
  }

  return groups.sort((a, b) => b.pageCount - a.pageCount);
}

// ─── LLM Classification ─────────────────────────

async function classifyWithLLM(
  groups: PathGroup[],
  siteUrl: string,
  siteName: string,
  settings: ExtensionSettings,
): Promise<PathGroup[]> {
  const groupSummary = groups.map(g => ({
    path: g.path,
    pageCount: g.pageCount,
    sampleUrls: g.sampleUrls.slice(0, 2),
  }));

  const prompt = `You are analyzing the website "${siteName}" at ${siteUrl}.

The following URL path groups were found in the site's navigation and sitemap:

${JSON.stringify(groupSummary, null, 2)}

For each path group, determine:
1. Is this a DOCUMENTATION section? (guides, tutorials, API reference, getting started, concepts, examples, etc.)
2. Give it a short human-readable label (e.g., "Documentation", "API Reference", "Blog", "Community")

Return ONLY a JSON array in this exact format (no markdown, no explanation):
[
  { "path": "/docs/", "isDocumentation": true, "label": "Documentation" },
  { "path": "/blog/", "isDocumentation": false, "label": "Blog" }
]`;

  try {
    const content = await invokeScopeClassifier(prompt, settings);

    // Parse LLM response — extract JSON from response
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.warn('[Scope Analyzer] LLM response was not valid JSON, using heuristic fallback');
      return applyHeuristicClassification(groups);
    }

    const classifications = JSON.parse(jsonMatch[0]) as Array<{
      path: string;
      isDocumentation: boolean;
      label: string;
    }>;

    // Merge LLM classifications with original groups
    const classMap = new Map(classifications.map(c => [c.path, c]));

    return groups.map(group => {
      const classification = classMap.get(group.path);
      if (classification) {
        return {
          ...group,
          isDocumentation: classification.isDocumentation,
          label: classification.label,
        };
      }
      return group;
    });
  } catch (error) {
    console.error('[Scope Analyzer] LLM classification failed, using heuristic fallback:', error);
    return applyHeuristicClassification(groups);
  }
}

async function invokeScopeClassifier(prompt: string, settings: ExtensionSettings): Promise<string> {
  const provider = settings.llmProvider || 'openai';
  const model = getModelConfig('ultra-fast', provider).name;

  if (provider === 'google') {
    if (!settings.googleApiKey?.trim()) {
      throw new Error('Google API key not configured. Please set it in Settings → API Keys.');
    }
    return invokeGoogleScopeClassifier(prompt, model, settings.googleApiKey.trim());
  }

  if (!settings.openaiApiKey?.trim()) {
    throw new Error('OpenAI API key not configured. Please set it in Settings → API Keys.');
  }
  return invokeOpenAIScopeClassifier(prompt, model, settings.openaiApiKey.trim());
}

async function invokeOpenAIScopeClassifier(prompt: string, model: string, apiKey: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_completion_tokens: 512,
      messages: [
        {
          role: 'system',
          content: 'Return only valid JSON. Do not include markdown fences or explanation.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const message = (error as { error?: { message?: string } }).error?.message || response.statusText;
    throw new Error(`OpenAI scope classification failed: ${message}`);
  }

  const data = await response.json() as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenAI scope classification returned no content.');
  }
  return content;
}

async function invokeGoogleScopeClassifier(prompt: string, model: string, apiKey: string): Promise<string> {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: prompt,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 512,
      },
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const message =
      (error as { error?: { message?: string } }).error?.message ||
      response.statusText;
    throw new Error(`Google scope classification failed: ${message}`);
  }

  const data = await response.json() as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };
  const content = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!content) {
    throw new Error('Google scope classification returned no content.');
  }
  return content;
}

// ─── Heuristic Fallback ──────────────────────────

function applyHeuristicClassification(groups: PathGroup[]): PathGroup[] {
  const docPatterns = [
    /^\/docs?\//i,
    /^\/guide/i,
    /^\/tutorial/i,
    /^\/api/i,
    /^\/reference/i,
    /^\/learn/i,
    /^\/getting-started/i,
    /^\/concepts/i,
    /^\/examples/i,
    /^\/manual/i,
    /^\/handbook/i,
    /^\/howto/i,
    /^\/intro/i,
    /^\/overview/i,
    /^\/syntax/i,
    /^\/config/i,
    /^\/ecosystem/i,
  ];

  const nonDocPatterns = [
    /^\/blog/i,
    /^\/news/i,
    /^\/community/i,
    /^\/forum/i,
    /^\/pricing/i,
    /^\/about/i,
    /^\/contact/i,
    /^\/careers/i,
    /^\/legal/i,
    /^\/privacy/i,
    /^\/terms/i,
    /^\/changelog/i,
    /^\/releases/i,
    /^\/login/i,
    /^\/signup/i,
    /^\/auth/i,
    /^\/support/i,
    /^\/status/i,
  ];

  return groups.map(group => {
    const isDoc = docPatterns.some(p => p.test(group.path));
    const isNonDoc = nonDocPatterns.some(p => p.test(group.path));

    return {
      ...group,
      isDocumentation: isDoc || (!isNonDoc && group.pageCount > 5),
      label: group.label.charAt(0).toUpperCase() + group.label.slice(1),
    };
  });
}
