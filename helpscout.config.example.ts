/**
 * HelpScout Docs Configuration
 *
 * Copy this file to helpscout.config.ts and customize for your app.
 */

export interface ArticleConfig {
  file: string;
  title: string;
  collection: string;
  order: number;
}

export interface HelpScoutConfig {
  // HelpScout site name (must match exactly in HelpScout)
  siteName: string;

  // Environment variable name for API key
  apiKeyEnvVar: string;

  // Fallback API key (for development only - prefer env var)
  apiKeyFallback?: string;

  // Collections to create/sync (in order)
  collections: string[];

  // Article definitions
  articles: ArticleConfig[];

  // Mapping from article title to constant name for beacon-articles.ts
  titleToConstant: Record<string, string>;

  // Output path for generated beacon-articles.ts (relative to this directory)
  beaconArticlesOutput: string;
}

const config: HelpScoutConfig = {
  siteName: 'Your App Name',

  apiKeyEnvVar: 'HELPSCOUT_DOCS_API_KEY',
  // apiKeyFallback: 'your-api-key-here', // Only for development

  beaconArticlesOutput: '../src/lib/beacon-articles.ts',

  collections: [
    'Getting Started',
    'Features',
    'Account & Billing',
    'Troubleshooting',
  ],

  articles: [
    // Getting Started
    { file: 'articles/01-getting-started.md', title: 'Getting Started', collection: 'Getting Started', order: 1 },
    { file: 'articles/02-quick-tour.md', title: 'Quick Tour', collection: 'Getting Started', order: 2 },

    // Features
    { file: 'articles/03-main-feature.md', title: 'Main Feature', collection: 'Features', order: 1 },

    // Account & Billing
    { file: 'articles/pricing.md', title: 'Pricing', collection: 'Account & Billing', order: 1 },

    // Troubleshooting
    { file: 'articles/faq.md', title: 'FAQ', collection: 'Troubleshooting', order: 1 },
  ],

  titleToConstant: {
    'Getting Started': 'GETTING_STARTED',
    'Quick Tour': 'QUICK_TOUR',
    'Main Feature': 'MAIN_FEATURE',
    'Pricing': 'PRICING',
    'FAQ': 'FAQ',
  },
};

export default config;
