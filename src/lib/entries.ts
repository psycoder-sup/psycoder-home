import { getCollection, type CollectionEntry } from 'astro:content';

type Kind = 'articles' | 'projects';

/** Published entries, newest first. Drafts are included while running `pnpm dev`. */
export async function published<K extends Kind>(kind: K): Promise<CollectionEntry<K>[]> {
  const entries = (await getCollection(kind, (e) => import.meta.env.DEV || !e.data.draft)) as CollectionEntry<K>[];
  return entries.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

export const formatDate = (d: Date) =>
  `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
