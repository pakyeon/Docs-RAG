import TurndownService from 'turndown';
// @ts-expect-error Turndown GFM plugin doesn't have good types
import { gfm } from 'turndown-plugin-gfm';
import type { ExtensionMessage } from '@/types';

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    switch (message.type) {
      case 'EXTRACT_NAV_LINKS':
        sendResponse({ links: extractNavLinks() });
        break;

      case 'EXTRACT_PAGE_CONTENT':
        try {
          const content = extractPageContent();
          sendResponse({ content, error: null });
        } catch (e) {
          sendResponse({ content: null, error: String(e) });
        }
        break;

      default:
        break;
    }
    return false;
  }
);

/** Extract all links from <nav> elements on the page */
function extractNavLinks(): string[] {
  const links = new Set<string>();
  const navElements = document.querySelectorAll('nav');

  navElements.forEach((nav) => {
    const anchors = nav.querySelectorAll('a[href]');
    anchors.forEach((a) => {
      const href = (a as HTMLAnchorElement).href;
      if (href && !href.startsWith('javascript:') && !href.startsWith('#')) {
        links.add(href);
      }
    });
  });

  return Array.from(links);
}

/** Extract the main content from the page and convert to markdown */
function extractPageContent() {
  // Find the main content area using common documentation selectors
  const selectors = [
    '.md-content__inner', '.md-content', // MkDocs Material (e.g. Pydantic)
    '.vp-doc', '.VPDoc', '.theme-doc-markdown', 'main', 'article',
    '[role="main"]', '.markdown-body', '.content', '.prose',
    '.rst-content', '.theme-default-content', '.markdown-section',
  ];

  let mainContent: Element | null = null;

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el && el.textContent && el.textContent.trim().length > 100) {
      mainContent = el;
      break;
    }
  }

  if (!mainContent) {
    mainContent = document.body;
  }

  // Clone to avoid modifying the live DOM
  const clone = mainContent.cloneNode(true) as HTMLElement;

  // Remove unwanted elements
  const removeSelectors = [
    'header', 'footer', 'nav',
    '[role="navigation"]', '[role="banner"]',
    '.sidebar', '.toc', '.table-of-contents',
    '.breadcrumb', '.pagination',
    'script', 'style', 'noscript', 'iframe',
    '.ad', '.advertisement', '[data-ad]',
    '[aria-hidden="true"]',
  ];

  removeSelectors.forEach((sel) => {
    clone.querySelectorAll(sel).forEach((el) => el.remove());
  });

  // Extract Title (from page or cloned content)
  const titleEl = document.querySelector('title');
  const h1El = clone.querySelector('h1');
  const title = h1El ? h1El.textContent?.trim() : (titleEl ? titleEl.textContent?.trim() : document.title);

  // Extract Headings
  const headings: { level: number; text: string; id: string }[] = [];
  clone.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => {
    const level = parseInt(h.tagName.substring(1), 10);
    const text = h.textContent?.trim() || '';
    const id = h.id || slugify(text);
    if (text) {
      headings.push({ level, text, id });
    }
  });

  // Convert to Markdown
  const turndownService = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });
  turndownService.use(gfm);

  // Preserve pre/code formats better by removing syntax highlighting spans which turndown might trip on
  clone.querySelectorAll('pre code').forEach(codeBlock => {
    codeBlock.innerHTML = codeBlock.textContent || '';
  });

  const markdown = turndownService.turndown(clone.innerHTML);

  return {
    url: window.location.href,
    title: title || '',
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    html: clone.innerHTML, 
    text: markdown, 
    headings,
  };
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
