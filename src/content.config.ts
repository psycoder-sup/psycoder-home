// Articles and projects live under src/content/, one Markdown/MDX file each, or one folder
// each (`my-post/index.mdx`) when the entry has its own images or components next to it.
// The frontmatter is checked against these schemas at build time.

import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** Page widths an entry can pick with `width:`. (Not `layout:`, which MDX reserves.) */
export const WIDTHS = ['prose', 'wide', 'full'] as const;

const entry = ({ image }: SchemaContext) =>
  z.object({
    title: z.string(),
    date: z.coerce.date(),
    summary: z.string().optional(),
    /** Image next to the entry, e.g. `./cover.jpg`. Shown at the top of the page. */
    cover: image().optional(),
    coverAlt: z.string().optional(),
    /** This entry's highlight color (links, quotes, rules), e.g. `'#7bd88f'`. */
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{3,8}$/)
      .optional(),
    /** `prose` is a narrow reading column; `wide` gives images and interactive pieces more room;
     *  `full` hands the entry the whole page: no header, cover or column, just its own content. */
    width: z.enum(WIDTHS).default('prose'),
    /** Drafts show up in `pnpm dev` only. */
    draft: z.boolean().default(false),
  });

const articles = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/articles' }),
  schema: entry,
});

const projects = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/projects' }),
  schema: (ctx) =>
    entry(ctx).extend({
      /** Link the list entry straight here (repo, live site) instead of the project's own page. */
      url: z.url().optional(),
      path: z.string().regex(/^\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/).optional(),
    }),
});

export const collections = { articles, projects };
