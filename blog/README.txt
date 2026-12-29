Fortitude Blog S3 Bucket — Authoring Guide for AI Agents & Contributors
========================================================================

This S3 bucket backs the Fortitude Blog at:
  https://fortitude.grexie.com/blog/

IMPORTANT SECURITY & VISIBILITY RULES
-------------------------------------
1. This file (`README.txt`, case-insensitive) is NEVER served publicly and NEVER
   appears in the blog index, home page, or `/sitemap.xml`.
2. Dotfiles and dot-directories (any path segment starting with `.`, such as
   `.DS_Store`, `.draft.md`, `images/.tmp.png`) are NEVER served or listed.
3. Raw `.md` files are NEVER served directly. Every published blog post is
   rendered strictly as HTML at `/blog/<slug>/`. Requesting `/blog/<slug>.md`
   returns HTTP 404.

HOW TO CREATE A BLOG POST
-------------------------
1. Choose a clean lowercase URL slug using letters, digits, and hyphens, e.g.:
     stable-testnet-announcement.md
   It will automatically be published at:
     https://fortitude.grexie.com/blog/stable-testnet-announcement/
   and included in:
     - https://fortitude.grexie.com/blog/
     - https://fortitude.grexie.com/blog/rss.xml (RSS 2.0 feed with rendered HTML)
     - https://fortitude.grexie.com/ (the 2 most recent posts appear on the home page)
     - https://fortitude.grexie.com/sitemap.xml

2. Place the `.md` file at the root of this S3 bucket with YAML frontmatter
   containing `title` and `date` (YYYY-MM-DD):

   ---
   title: Announcing the Fortitude Stable Testnet
   date: 2026-12-29
   summary: Optional 1-2 sentence excerpt shown on the home page, blog index, and OpenGraph tags.
   author: Fortitude Engineering
   tags: testnet, protocol, post-quantum
   image: images/stable-testnet-announcement/hero.png
   ---

   Introductory paragraph...

   ## Architecture Overview

   Headings (`##` and `###`) automatically populate the left-sidebar Table of
   Contents under the post's title.

   ### Deterministic Execution

   Fenced code blocks receive automatic syntax highlighting (`forlica`, `solidity`,
   `rust`, `wit`, `ts`, `js`, `json`, `bash`, `toml`, `yaml`):

   ```forlica
   pragma forlica ^0.8.0;
   contract Example {
       function ping() external pure returns (uint64) { return 1; }
   }
   ```

   Inline math ($x \cdot y = k$) and display math render server-side to native
   HTML5 MathML (zero client-side JS required):

   $$
   \text{fuel} = 65{,}000 + 15{,}000 \cdot 2^{\text{log\_rows} - 8}
   $$

   All raw HTML (including raw `<math>` tags) is escaped as literal text for
   XSS safety — write all mathematical formulas using LaTeX (`$...$` / `$$...$$`).

HOW TO ADD IMAGES
-----------------
1. Upload images anywhere in this S3 bucket (recommended convention:
     images/<slug>/<filename>.png
   ). Allowed image extensions: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`,
   `.avif`, `.svg`.
2. Reference images in your Markdown using a relative path:
     ![Dual-axis throughput chart](images/stable-testnet-announcement/chart.png "Measured Maranaia throughput")
   The optional quoted title becomes a styled `<figcaption>` below the image.
   Relative URLs resolve automatically to:
     /blog/images/stable-testnet-announcement/chart.png

SORTING & HOME PAGE DISPLAY
---------------------------
- Posts are sorted newest-first by frontmatter `date` (`YYYY-MM-DD`, descending),
  breaking ties alphabetically by slug.
- The 2 most recent published posts are automatically featured in the Blog
  section on https://fortitude.grexie.com/.
- To hide a work-in-progress draft until ready, either prefix the filename with
  a dot (`.my-draft.md`) or keep it outside the bucket root until ready to publish.
