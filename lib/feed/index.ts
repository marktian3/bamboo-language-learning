export type FeedCategory = 'chengyu' | 'phrases' | 'world' | 'classics';

export interface FeedItem {
  id: string;
  title: string;
  subtitle?: string;
  category: FeedCategory;
  /**
   * Internal 1–10 difficulty score for granular sorting & future adaptive recommendations:
   * 1–2: Foundations (HSK 2–3)
   * 3–4: Lower-Intermediate (HSK 3–4)
   * 5–6: Intermediate (HSK 4–5)
   * 7–8: Upper-Intermediate (HSK 5–6)
   * 9–10: Advanced / Literary (HSK 6+)
   */
  difficulty: number;
  hsk: string;
  publishedAt: string; // YYYY-MM-DD
  summary: string;
  author?: string;
  text: string;
}

export interface FeedManifest {
  updatedAt: string;
  items: FeedItem[];
}

export const FEED_CATEGORY_LABELS: Record<FeedCategory, string> = {
  chengyu: 'Daily Chengyu',
  phrases: 'Everyday Phrases',
  world: 'World & Culture',
  classics: 'Classics',
};

let cachedFeed: FeedItem[] | null = null;

export async function fetchFeedItems(): Promise<FeedItem[]> {
  if (cachedFeed) {
    return cachedFeed;
  }

  const res = await fetch('/feed/index.json');
  if (!res.ok) {
    throw new Error(`Failed to load reading feed (${res.status})`);
  }
  const manifest = (await res.json()) as FeedManifest;
  cachedFeed = manifest.items;
  return manifest.items;
}
