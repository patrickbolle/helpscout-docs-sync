# HelpScout Docs Sync

Sync markdown documentation to HelpScout Docs and generate article ID constants for in-app help links.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure
cp helpscout.config.example.ts helpscout.config.ts
# Edit helpscout.config.ts with your settings

# 3. Set API key
export HELPSCOUT_DOCS_API_KEY=your-api-key

# 4. Create your articles directory and markdown files
mkdir articles
echo "# Getting Started\n\nWelcome!" > articles/01-getting-started.md

# 5. Sync!
npm run sync
```

## Setup

### 1. Get HelpScout API Key

1. Go to HelpScout → Your Profile → API Keys
2. Generate a Docs API key
3. Set it as an environment variable: `export HELPSCOUT_DOCS_API_KEY=your-key`

### 2. Create HelpScout Site

Create your Docs site in HelpScout. The site name must match `siteName` in your config.

### 3. Configure

Copy `helpscout.config.example.ts` to `helpscout.config.ts` and customize:

```typescript
const config: HelpScoutConfig = {
  siteName: 'Your App',                    // Must match HelpScout site name
  apiKeyEnvVar: 'HELPSCOUT_DOCS_API_KEY',  // Env var for API key
  beaconArticlesOutput: '../src/lib/beacon-articles.ts',

  collections: ['Getting Started', 'Features'],

  articles: [
    { file: 'articles/intro.md', title: 'Introduction', collection: 'Getting Started', order: 1 },
  ],

  titleToConstant: {
    'Introduction': 'INTRO',
  },
};
```

### 4. Write Documentation

Create markdown files with H1 titles:

```markdown
# Introduction

Welcome to our app! This guide will help you get started.

## First Steps

1. Create an account
2. Configure settings

See **Getting Started** for more details.
```

The H1 title is stripped (HelpScout uses the `title` field from config).

### 5. Sync

```bash
# Preview changes (recommended)
npm run sync:dry-run

# Sync all articles
npm run sync

# Sync specific article
npx tsx sync.ts --article=intro

# Full rebuild (deletes all articles and recreates - changes IDs!)
npx tsx sync.ts --full
```

## Features

### Cross-Linking

Use `**Article Title**` (bold text) to create links between articles:

```markdown
For setup instructions, see **Getting Started**.
```

The sync script automatically converts these to clickable links.

### Importing Existing Articles

If you already have articles in HelpScout, the sync script will:
1. Fetch all existing article IDs
2. Populate the local cache
3. Generate `beacon-articles.ts` with real IDs

Just run `npm run sync` and it will discover existing articles automatically.

### Generated File

After syncing, `beacon-articles.ts` is generated with article IDs:

```typescript
export const BEACON_ARTICLES = {
  // Getting Started
  INTRO: '12345abc',
  GETTING_STARTED: '67890def',
} as const;
```

Use these in your app to open contextual help:

```typescript
import { BEACON_ARTICLES } from './beacon-articles';

// Open article in HelpScout Beacon
Beacon('article', BEACON_ARTICLES.INTRO);
```

## Commands

| Command | Description |
|---------|-------------|
| `npm run sync` | Sync all changed articles |
| `npm run sync:dry-run` | Preview changes without syncing |
| `npx tsx sync.ts --article=X` | Sync articles matching "X" |
| `npx tsx sync.ts --full` | Delete all and recreate (changes IDs!) |
| `npx tsx sync.ts --verbose` | Show detailed output |

## File Structure

```
helpscout-docs-sync/
├── sync.ts                    # Main sync script
├── helpscout.config.ts        # Your configuration (gitignored)
├── helpscout.config.example.ts # Example config
├── .helpscout-cache.json      # Article ID cache (gitignored)
└── articles/                  # Your markdown files
    ├── 01-getting-started.md
    └── ...
```

## Important Notes

- **Article IDs are stable** - Normal syncs keep IDs. Only `--full` changes them.
- **Don't use `--full` unless necessary** - It breaks existing help links.
- **`beacon-articles.ts` is auto-generated** - Don't edit manually.
- **Cache is local** - `.helpscout-cache.json` stores IDs locally. Commit it if you want to share state across machines.

## Troubleshooting

### "Site not found"
Make sure `siteName` in config matches your HelpScout Docs site name exactly.

### "Article not found" in Beacon
Run `npm run sync` to regenerate IDs. Check that the article title in `titleToConstant` matches exactly.

### Rate limiting
The script handles rate limiting automatically with retries and delays.
