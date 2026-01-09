#!/usr/bin/env npx tsx
/**
 * HelpScout Docs Sync Script
 *
 * A reusable script for syncing markdown documentation to HelpScout Docs.
 * Configure via helpscout.config.ts in the same directory.
 *
 * Usage:
 *   npx tsx sync.ts [options]
 *
 * Options:
 *   --full        Delete all articles and recreate (destructive - changes IDs!)
 *   --dry-run     Show what would be changed without making changes
 *   --article=X   Only sync a specific article by title (partial match)
 *   --verbose     Show detailed output
 *
 * Examples:
 *   npx tsx sync.ts                    # Incremental update (default)
 *   npx tsx sync.ts --dry-run          # Preview changes
 *   npx tsx sync.ts --article=GitHub   # Update GitHub-related articles
 *   npx tsx sync.ts --full             # Full rebuild (use sparingly!)
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { marked } from 'marked';
import config, { type ArticleConfig, type HelpScoutConfig } from './helpscout.config.js';

// Configuration
const API_KEY = process.env[config.apiKeyEnvVar] || config.apiKeyFallback || '';
const BASE_URL = 'https://docsapi.helpscout.net/v1';
const DOCS_DIR = import.meta.dirname;
const CACHE_FILE = path.join(import.meta.dirname, '.helpscout-cache.json');

if (!API_KEY) {
  console.error(`Error: No API key found. Set ${config.apiKeyEnvVar} environment variable.`);
  process.exit(1);
}

// Parse CLI args
const args = process.argv.slice(2);
const flags = {
  full: args.includes('--full'),
  dryRun: args.includes('--dry-run'),
  verbose: args.includes('--verbose'),
  article: args.find(a => a.startsWith('--article='))?.split('=')[1],
};

const headers = {
  'Authorization': `Basic ${Buffer.from(API_KEY + ':X').toString('base64')}`,
  'Content-Type': 'application/json',
};

// Types
interface Collection {
  id: string;
  name: string;
}

interface CachedArticle {
  id: string;
  title: string;
  file: string;
  contentHash: string;
  publicUrl: string;
  collectionId: string;
}

interface Cache {
  siteId: string;
  collections: Record<string, string>; // name -> id
  articles: Record<string, CachedArticle>; // title -> article data
  articleUrls: Record<string, string>; // title -> publicUrl (for cross-linking)
}

// Utilities
function log(message: string) {
  console.log(message);
}

function verbose(message: string) {
  if (flags.verbose) console.log(`  [verbose] ${message}`);
}

function hashContent(content: string): string {
  return crypto.createHash('md5').update(content).digest('hex');
}

function loadCache(): Cache {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
    }
  } catch (e) {
    verbose('Cache file corrupted, starting fresh');
  }
  return { siteId: '', collections: {}, articles: {}, articleUrls: {} };
}

function saveCache(cache: Cache) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

async function delay(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

// API helpers with retry logic
async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; data?: T; error?: string; headers?: Headers }> {
  const maxRetries = 3;
  let lastError = '';

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });

      if (res.status === 429) {
        // Rate limited - wait and retry
        const retryAfter = parseInt(res.headers.get('Retry-After') || '5');
        log(`  Rate limited, waiting ${retryAfter}s...`);
        await delay(retryAfter * 1000);
        continue;
      }

      if (!res.ok) {
        const text = await res.text();
        return { ok: false, error: `${res.status}: ${text}` };
      }

      // For DELETE/PUT/POST that return no body
      if (res.status === 204 || res.headers.get('content-length') === '0') {
        return { ok: true, headers: res.headers };
      }

      const data = await res.json();
      return { ok: true, data, headers: res.headers };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (attempt < maxRetries) {
        verbose(`Request failed, retrying (${attempt}/${maxRetries})...`);
        await delay(1000 * attempt);
      }
    }
  }

  return { ok: false, error: lastError };
}

// API functions
async function getSites(): Promise<any[]> {
  const result = await apiRequest<any>(`${BASE_URL}/sites`);
  return result.data?.sites?.items || [];
}

async function getCollections(siteId: string): Promise<Collection[]> {
  const result = await apiRequest<any>(`${BASE_URL}/collections?siteId=${siteId}`);
  return result.data?.collections?.items || [];
}

async function getArticlesInCollection(collectionId: string): Promise<any[]> {
  const result = await apiRequest<any>(`${BASE_URL}/collections/${collectionId}/articles`);
  return result.data?.articles?.items || [];
}

async function getArticleDetails(articleId: string): Promise<any> {
  const result = await apiRequest<any>(`${BASE_URL}/articles/${articleId}`);
  return result.data?.article;
}

async function createCollection(siteId: string, name: string, order: number): Promise<string | null> {
  if (flags.dryRun) {
    log(`  [dry-run] Would create collection: ${name}`);
    return `dry-run-${name}`;
  }

  const result = await apiRequest<any>(`${BASE_URL}/collections`, {
    method: 'POST',
    body: JSON.stringify({ siteId, name, visibility: 'public', order }),
  });

  if (!result.ok) {
    log(`  Error creating collection ${name}: ${result.error}`);
    return null;
  }

  const id = result.headers?.get('Location')?.split('/').pop();
  log(`  Created collection: ${name} (${id})`);
  return id || null;
}

async function createArticle(
  collectionId: string,
  title: string,
  htmlContent: string,
  order: number
): Promise<string | null> {
  if (flags.dryRun) {
    log(`  [dry-run] Would create article: ${title}`);
    return `dry-run-${title}`;
  }

  const result = await apiRequest<any>(`${BASE_URL}/articles`, {
    method: 'POST',
    body: JSON.stringify({
      collectionId,
      name: title,
      text: htmlContent,
      status: 'published',
      order,
    }),
  });

  if (!result.ok) {
    log(`  Error creating article ${title}: ${result.error}`);
    return null;
  }

  const id = result.headers?.get('Location')?.split('/').pop();
  return id || null;
}

async function updateArticle(articleId: string, htmlContent: string, title?: string): Promise<boolean> {
  if (flags.dryRun) {
    log(`  [dry-run] Would update article: ${title || articleId}`);
    return true;
  }

  const body: any = { text: htmlContent };
  if (title) body.name = title;

  const result = await apiRequest<any>(`${BASE_URL}/articles/${articleId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

  if (!result.ok) {
    log(`  Error updating article ${articleId}: ${result.error}`);
    return false;
  }

  return true;
}

async function deleteArticle(articleId: string): Promise<boolean> {
  if (flags.dryRun) {
    log(`  [dry-run] Would delete article: ${articleId}`);
    return true;
  }

  const result = await apiRequest(`${BASE_URL}/articles/${articleId}`, { method: 'DELETE' });
  return result.ok;
}

// Content processing
function processMarkdownContent(rawContent: string, articleUrls: Record<string, string>): string {
  // Remove H1 title (HelpScout uses the title field)
  let content = rawContent.replace(/^# .+\n+/, '');

  // Replace **Article Title** with [Article Title](url) for cross-linking
  for (const [title, url] of Object.entries(articleUrls)) {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`\\*\\*${escaped}\\*\\*`, 'g');
    content = content.replace(pattern, `[${title}](${url})`);
  }

  return content;
}

async function convertToHtml(markdown: string): Promise<string> {
  return marked(markdown);
}

// Generate beacon-articles.ts
function generateBeaconArticles(cache: Cache, cfg: HelpScoutConfig) {
  log('\nGenerating beacon-articles.ts...');

  const entries: string[] = [];

  // Group by collection for readability
  for (const collectionName of cfg.collections) {
    const collectionArticles = cfg.articles.filter(a => a.collection === collectionName);
    if (collectionArticles.length === 0) continue;

    entries.push(`\n\t// ${collectionName}`);
    for (const article of collectionArticles) {
      const constant = cfg.titleToConstant[article.title];
      if (!constant) {
        verbose(`No constant mapping for: ${article.title}`);
        continue;
      }

      if (cache.articles[article.title]) {
        entries.push(`\t${constant}: '${cache.articles[article.title].id}',`);
      } else {
        entries.push(`\t${constant}: '', // Not synced yet`);
      }
    }
  }

  const content = `/**
 * HelpScout Beacon article IDs for contextual help
 * These IDs correspond to articles in the ${cfg.siteName} HelpScout Docs site
 *
 * Auto-generated by: npx tsx sync.ts
 * Last updated: ${new Date().toISOString()}
 */

export const BEACON_ARTICLES = {${entries.join('\n')}
} as const;

export type BeaconArticleKey = keyof typeof BEACON_ARTICLES;
`;

  const outputPath = path.resolve(import.meta.dirname, cfg.beaconArticlesOutput);
  const outputDir = path.dirname(outputPath);

  // Create directory if it doesn't exist
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  fs.writeFileSync(outputPath, content);
  log(`  Written to: ${outputPath}`);
}

// Main sync logic
async function syncDocs() {
  log('HelpScout Docs Sync');
  log('==================');
  log(`Site: ${config.siteName}\n`);
  if (flags.dryRun) log('[DRY RUN MODE - No changes will be made]\n');
  if (flags.full) log('[FULL REBUILD MODE - All articles will be recreated]\n');
  if (flags.article) log(`[ARTICLE FILTER: "${flags.article}"]\n`);

  // Load cache
  let cache = loadCache();
  if (flags.full) {
    cache = { siteId: '', collections: {}, articles: {}, articleUrls: {} };
  }

  // Get site
  log('Connecting to HelpScout...');
  const sites = await getSites();
  const site = sites.find(s =>
    s.title === config.siteName ||
    s.subDomain === config.siteName.toLowerCase()
  );

  if (!site) {
    log(`Error: "${config.siteName}" site not found in HelpScout. Create it first.`);
    process.exit(1);
  }

  cache.siteId = site.id;
  log(`Using site: ${site.title} (${site.id})`);

  // Sync collections
  log('\nSyncing collections...');
  const existingCollections = await getCollections(site.id);
  const collectionMap = new Map<string, string>();

  for (const col of existingCollections) {
    collectionMap.set(col.name, col.id);
    cache.collections[col.name] = col.id;
  }

  for (let i = 0; i < config.collections.length; i++) {
    const name = config.collections[i];
    if (!collectionMap.has(name)) {
      const id = await createCollection(site.id, name, i + 1);
      if (id) {
        collectionMap.set(name, id);
        cache.collections[name] = id;
      }
      await delay(200);
    } else {
      verbose(`Collection exists: ${name}`);
    }
  }

  // Build existing article index from HelpScout
  log('\nIndexing existing articles...');
  const remoteArticles = new Map<string, { id: string; collectionId: string }>();

  for (const [, collectionId] of collectionMap) {
    const articles = await getArticlesInCollection(collectionId);
    for (const article of articles) {
      remoteArticles.set(article.name, { id: article.id, collectionId });
    }
    await delay(100);
  }

  verbose(`Found ${remoteArticles.size} existing articles`);

  // Populate cache with existing articles (ensures beacon-articles.ts can be generated)
  for (const [name, { id, collectionId }] of remoteArticles) {
    if (!cache.articles[name]) {
      cache.articles[name] = {
        id,
        title: name,
        file: config.articles.find(a => a.title === name)?.file || '',
        contentHash: '',
        publicUrl: '',
        collectionId,
      };
    }
  }

  // If full rebuild, delete all existing articles
  if (flags.full && !flags.dryRun) {
    log('\nDeleting all existing articles for full rebuild...');
    for (const [name, { id }] of remoteArticles) {
      log(`  Deleting: ${name}`);
      await deleteArticle(id);
      await delay(100);
    }
    remoteArticles.clear();
    cache.articles = {};
    cache.articleUrls = {};
  }

  // Filter articles if specified
  let articlesToSync = config.articles;
  if (flags.article) {
    const filter = flags.article.toLowerCase();
    articlesToSync = config.articles.filter(a =>
      a.title.toLowerCase().includes(filter) ||
      a.file.toLowerCase().includes(filter)
    );
    log(`\nFiltered to ${articlesToSync.length} articles matching "${flags.article}"`);
  }

  // First pass: Create/update articles and collect info
  log('\nSyncing articles...');
  const createdArticles: Array<{ id: string; title: string; file: string }> = [];
  const updatedArticles: string[] = [];
  const skippedArticles: string[] = [];

  for (const article of articlesToSync) {
    const filePath = path.join(DOCS_DIR, article.file);

    if (!fs.existsSync(filePath)) {
      log(`  Warning: ${article.file} not found, skipping`);
      continue;
    }

    const rawContent = fs.readFileSync(filePath, 'utf-8');
    const contentHash = hashContent(rawContent);
    const collectionId = collectionMap.get(article.collection);

    if (!collectionId) {
      log(`  Warning: Collection "${article.collection}" not found for ${article.title}`);
      continue;
    }

    const cachedArticle = cache.articles[article.title];
    const remoteArticle = remoteArticles.get(article.title);

    // Check if article needs updating
    const needsCreate = !remoteArticle;
    const needsUpdate = cachedArticle && cachedArticle.contentHash !== contentHash;

    if (!needsCreate && !needsUpdate) {
      skippedArticles.push(article.title);
      verbose(`Unchanged: ${article.title}`);

      // Ensure URL is in cache
      if (remoteArticle && !cache.articleUrls[article.title]) {
        const details = await getArticleDetails(remoteArticle.id);
        if (details?.publicUrl) {
          cache.articleUrls[article.title] = details.publicUrl;
        }
        await delay(100);
      }
      continue;
    }

    // Process content (without cross-links for now - we'll add those in second pass)
    const processedContent = processMarkdownContent(rawContent, {});
    const htmlContent = await convertToHtml(processedContent);

    if (needsCreate) {
      log(`  Creating: ${article.title}`);
      const articleId = await createArticle(collectionId, article.title, htmlContent, article.order);

      if (articleId) {
        createdArticles.push({ id: articleId, title: article.title, file: article.file });

        // Fetch the public URL
        if (!flags.dryRun) {
          const details = await getArticleDetails(articleId);
          if (details?.publicUrl) {
            cache.articleUrls[article.title] = details.publicUrl;
          }
        }

        cache.articles[article.title] = {
          id: articleId,
          title: article.title,
          file: article.file,
          contentHash,
          publicUrl: cache.articleUrls[article.title] || '',
          collectionId,
        };
      }
    } else if (needsUpdate && remoteArticle) {
      log(`  Updating: ${article.title}`);
      updatedArticles.push(article.title);

      const success = await updateArticle(remoteArticle.id, htmlContent);
      if (success) {
        cache.articles[article.title] = {
          ...cachedArticle!,
          contentHash,
        };
      }
    }

    await delay(200);
  }

  // Second pass: Update all articles with cross-links
  if (createdArticles.length > 0 || updatedArticles.length > 0) {
    log('\nUpdating cross-links...');

    // Make sure we have URLs for all articles
    for (const [name, { id }] of remoteArticles) {
      if (!cache.articleUrls[name]) {
        const details = await getArticleDetails(id);
        if (details?.publicUrl) {
          cache.articleUrls[name] = details.publicUrl;
        }
        await delay(100);
      }
    }

    // Update articles that might have cross-links
    const articlesToUpdateLinks = [...createdArticles.map(a => a.title), ...updatedArticles];

    for (const title of articlesToUpdateLinks) {
      const article = articlesToSync.find(a => a.title === title);
      if (!article) continue;

      const filePath = path.join(DOCS_DIR, article.file);
      const rawContent = fs.readFileSync(filePath, 'utf-8');

      // Check if this article has cross-link references
      const hasCrossLinks = Object.keys(cache.articleUrls).some(t =>
        rawContent.includes(`**${t}**`)
      );

      if (!hasCrossLinks) {
        verbose(`No cross-links in: ${title}`);
        continue;
      }

      const processedContent = processMarkdownContent(rawContent, cache.articleUrls);
      const htmlContent = await convertToHtml(processedContent);

      const articleId = cache.articles[title]?.id || remoteArticles.get(title)?.id;
      if (articleId) {
        verbose(`Adding cross-links to: ${title}`);
        await updateArticle(articleId, htmlContent);
        await delay(150);
      }
    }
  }

  // Save cache
  if (!flags.dryRun) {
    saveCache(cache);
    verbose('Cache saved');
  }

  // Summary
  log('\n==================');
  log('Summary:');
  log(`  Created: ${createdArticles.length}`);
  log(`  Updated: ${updatedArticles.length}`);
  log(`  Unchanged: ${skippedArticles.length}`);

  if (flags.dryRun) {
    log('\n[DRY RUN - No changes were made]');
  }

  // Generate beacon-articles.ts with real IDs (always generate if we have articles)
  if (!flags.dryRun) {
    generateBeaconArticles(cache, config);
  }

  log('\nDone!');
}

// Run
syncDocs().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
