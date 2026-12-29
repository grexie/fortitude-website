//! Fortitude S3-backed Blog renderer (`solid-storage` VFS mounted at `/blog`) & Sitemap generator.
//!
//! Security & publishing guarantees:
//! - Dotfiles / dot-directories (`.*`) and `README.txt` (case-insensitive) are NEVER listed or served.
//! - Blog posts are ALWAYS rendered as HTML at `/blog/<slug>/` (never served as raw Markdown;
//!   `/blog/*.md` always returns 404 and `Accept: text/markdown` / `?raw=1` are ignored on blog routes).
//! - Images stored in the S3 bucket are served strictly from an allowlisted set of image extensions
//!   with path-traversal protection and sandboxed CSP for SVG.
//! - Supports YAML frontmatter (`title`, `date`, optional `summary`, `author`, `tags`, `image`),
//!   syntax-highlighted fenced code blocks, LaTeX -> native HTML5 MathML (`$...$`, `$$...$$`),
//!   safe allowlisted raw `<math>` MathML elements, and left-sidebar TOC headed by the post title.

use crate::reader::{escape, highlight_code, render_mathml, truncate_summary};
use pulldown_cmark::{html, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::collections::HashSet;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

const MAX_POST_BYTES: usize = 512 * 1024;
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct BlogPostMeta {
    pub slug: String,
    pub title: String,
    pub date: String,
    pub summary: String,
    pub author: String,
    pub tags: Vec<String>,
    #[allow(dead_code)]
    pub image: Option<String>,
    pub reading_minutes: usize,
}

#[derive(Debug, Default)]
struct Frontmatter {
    title: Option<String>,
    date: Option<String>,
    summary: Option<String>,
    author: Option<String>,
    tags: Vec<String>,
    image: Option<String>,
}

pub fn blog_root() -> String {
    std::env::var("FORT_BLOG_DIR")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/blog".to_string())
}

/// Rejects dotfiles, dot-directories, `README.txt` (any case), traversal, backslashes, or control chars.
pub fn is_forbidden_rel_path(rel: &str) -> bool {
    if rel.is_empty()
        || rel.starts_with('/')
        || rel.ends_with('/')
        || rel.contains('\\')
        || rel.bytes().any(|b| b < 0x20 || b == 0x7f)
    {
        return true;
    }
    for seg in rel.split('/') {
        if seg.is_empty() || seg.starts_with('.') || seg.eq_ignore_ascii_case("readme.txt") {
            return true;
        }
    }
    false
}

pub fn is_valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 160
        && !slug.starts_with('.')
        && !slug.eq_ignore_ascii_case("readme")
        && !slug.eq_ignore_ascii_case("readme.txt")
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn strip_quotes(v: &str) -> String {
    let t = v.trim();
    if t.len() >= 2
        && ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\'')))
    {
        t[1..t.len() - 1].trim().to_string()
    } else {
        t.to_string()
    }
}

fn parse_frontmatter(raw: &str) -> (Frontmatter, &str) {
    let normalized_start = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let rest = if let Some(r) = normalized_start.strip_prefix("---\n") {
        r
    } else if let Some(r) = normalized_start.strip_prefix("---\r\n") {
        r
    } else {
        return (Frontmatter::default(), normalized_start);
    };

    let mut fm_end: Option<(usize, usize)> = None;
    let mut offset = 0usize;
    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed == "---" || trimmed == "..." {
            fm_end = Some((offset, offset + line.len()));
            break;
        }
        offset += line.len();
    }
    let Some((yaml_end, body_start)) = fm_end else {
        return (Frontmatter::default(), normalized_start);
    };

    let yaml = &rest[..yaml_end];
    let body = &rest[body_start..];
    let mut fm = Frontmatter::default();
    let mut in_tags_list = false;

    for raw_line in yaml.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if in_tags_list && line.starts_with("- ") {
            let tag = strip_quotes(line.trim_start_matches("- "));
            if !tag.is_empty() {
                fm.tags.push(tag);
            }
            continue;
        }
        in_tags_list = false;
        let Some((k, v)) = line.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        let val = strip_quotes(v);
        match key.as_str() {
            "title" if !val.is_empty() => fm.title = Some(val),
            "date" if !val.is_empty() => fm.date = Some(val),
            "summary" | "description" | "excerpt" if !val.is_empty() => fm.summary = Some(val),
            "author" if !val.is_empty() => fm.author = Some(val),
            "image" | "cover" if !val.is_empty() => fm.image = Some(val),
            "tags" => {
                if val.is_empty() {
                    in_tags_list = true;
                } else {
                    let inner = val.trim_start_matches('[').trim_end_matches(']');
                    for part in inner.split(',') {
                        let t = strip_quotes(part);
                        if !t.is_empty() {
                            fm.tags.push(t);
                        }
                    }
                }
            }
            _ => {}
        }
    }

    (fm, body)
}

fn title_from_slug(slug: &str) -> String {
    slug.split(|c| c == '-' || c == '_')
        .filter(|s| !s.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_excerpt(body: &str) -> String {
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut in_para = false;
    let mut para = String::new();
    let mut list_depth = 0usize;
    let mut in_code = false;
    for ev in Parser::new_ext(body, options) {
        match ev {
            Event::Start(Tag::CodeBlock(_)) => in_code = true,
            Event::End(TagEnd::CodeBlock) => in_code = false,
            Event::Start(Tag::List(_)) => list_depth += 1,
            Event::End(TagEnd::List(_)) => list_depth = list_depth.saturating_sub(1),
            Event::Start(Tag::Paragraph) if !in_code && list_depth == 0 => {
                in_para = true;
                para.clear();
            }
            Event::End(TagEnd::Paragraph) if in_para => {
                in_para = false;
                let clean = para.split_whitespace().collect::<Vec<_>>().join(" ");
                if clean.len() >= 20 {
                    return truncate_summary(&clean, 190);
                }
            }
            Event::Text(t) | Event::Code(t) if in_para => para.push_str(&t),
            Event::SoftBreak | Event::HardBreak if in_para => para.push(' '),
            _ => {}
        }
    }
    String::new()
}

fn estimate_reading_minutes(body: &str) -> usize {
    let words = body.split_whitespace().count();
    (words / 220).max(1)
}

fn format_display_date(raw: &str) -> String {
    let date_part = raw.split('T').next().unwrap_or(raw).trim();
    let mut parts = date_part.split('-');
    let (Some(y), Some(m), Some(d)) = (parts.next(), parts.next(), parts.next()) else {
        return raw.trim().to_string();
    };
    let month = match m {
        "01" => "Jan",
        "02" => "Feb",
        "03" => "Mar",
        "04" => "Apr",
        "05" => "May",
        "06" => "Jun",
        "07" => "Jul",
        "08" => "Aug",
        "09" => "Sep",
        "10" => "Oct",
        "11" => "Nov",
        "12" => "Dec",
        _ => return raw.trim().to_string(),
    };
    let day = d.trim_start_matches('0');
    let day = if day.is_empty() { d } else { day };
    format!("{day} {month} {y}")
}

fn iso_date_only(raw: &str) -> Option<String> {
    let d = raw.split('T').next().unwrap_or(raw).trim();
    if d.len() == 10
        && d.as_bytes()[4] == b'-'
        && d.as_bytes()[7] == b'-'
        && d.bytes()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
    {
        Some(d.to_string())
    } else {
        None
    }
}

fn strip_leading_duplicate_h1<'a>(body: &'a str, fm_title: &str) -> &'a str {
    let trimmed = body.trim_start();
    if let Some((first, rest)) = trimmed.split_once('\n') {
        if let Some(h1) = first.trim().strip_prefix("# ") {
            if h1.trim().eq_ignore_ascii_case(fm_title.trim()) {
                return rest.trim_start();
            }
        }
    }
    trimmed
}

fn resolve_blog_image_url(raw_url: &str) -> Option<String> {
    let url = raw_url.trim();
    if url.is_empty()
        || url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || url.starts_with("//")
    {
        return None;
    }
    if url.starts_with("https://") {
        return Some(url.to_string());
    }
    if url.contains(':') {
        return None;
    }
    let rel = if let Some(r) = url.strip_prefix("/blog/") {
        r
    } else if url.starts_with('/') {
        return Some(url.to_string());
    } else {
        url.trim_start_matches("./")
    };
    if is_forbidden_rel_path(rel) || image_content_type(rel).is_none() {
        return None;
    }
    Some(format!("/blog/{rel}"))
}

fn resolve_blog_link_url(raw_url: &str) -> String {
    let url = raw_url.trim();
    if url.is_empty()
        || url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || url.starts_with("//")
    {
        return "#".into();
    }
    if url.starts_with("https://") || url.starts_with('/') || url.starts_with('#') {
        return url.into();
    }
    if url.contains(':') {
        return "#".into();
    }
    let clean = url.trim_start_matches("./");
    if let Some(slug) = clean.strip_suffix(".md") {
        if is_valid_slug(slug) {
            return format!("/blog/{slug}/");
        }
        return "#".into();
    }
    if is_forbidden_rel_path(clean) {
        return "#".into();
    }
    format!("/blog/{clean}")
}

pub fn image_content_type(rel: &str) -> Option<&'static str> {
    let (_, ext) = rel.rsplit_once('.')?;
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "avif" => Some("image/avif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

/// Safe allowlisted raw MathML pass-through (zero script, zero event handlers, zero arbitrary HTML).
fn is_safe_raw_mathml(fragment: &str) -> bool {
    let trimmed = fragment.trim();
    if !trimmed.starts_with('<') || !trimmed.ends_with('>') {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("<script")
        || lower.contains("javascript:")
        || lower.contains("vbscript:")
        || lower.contains("href=")
        || lower.contains("xlink:href")
        || lower.contains("style=")
        || lower.contains(" on")
        || lower.contains("\ton")
        || lower.contains("\non")
    {
        return false;
    }
    const ALLOWED: &[&str] = &[
        "math", "mrow", "mi", "mn", "mo", "ms", "mtext", "mspace", "mfrac", "msqrt", "mroot",
        "msup", "msub", "msubsup", "munder", "mover", "munderover", "mmultiscripts", "mprescripts",
        "none", "mtable", "mtr", "mtd", "mpadded", "mphantom", "menclose", "mstyle", "merror",
        "semantics", "annotation", "annotation-xml",
    ];
    let mut rest = lower.as_str();
    let mut saw_tag = false;
    while let Some(idx) = rest.find('<') {
        rest = &rest[idx + 1..];
        let Some(end) = rest.find('>') else {
            return false;
        };
        let inside = rest[..end].trim();
        rest = &rest[end + 1..];
        if inside.is_empty() || inside.starts_with('!') || inside.starts_with('?') {
            return false;
        }
        let tag_body = inside.trim_start_matches('/').trim_end_matches('/').trim();
        let tag_name = tag_body
            .split(|c: char| c.is_ascii_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        if !ALLOWED.contains(&tag_name) {
            return false;
        }
        saw_tag = true;
    }
    saw_tag
}

/// Lists all valid published blog posts from the mounted S3 bucket, sorted newest-first by `date`.
pub fn list_posts() -> Vec<BlogPostMeta> {
    let root = blog_root();
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut posts = Vec::new();
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if is_forbidden_rel_path(&name) {
            continue;
        }
        let Some(slug) = name.strip_suffix(".md") else {
            continue;
        };
        if !is_valid_slug(slug) {
            continue;
        }
        let full = Path::new(&root).join(&name);
        let Ok(bytes) = fs::read(&full) else {
            continue;
        };
        if bytes.len() > MAX_POST_BYTES {
            continue;
        }
        let Ok(source) = String::from_utf8(bytes) else {
            continue;
        };
        let (fm, body) = parse_frontmatter(&source);
        let title = fm.title.unwrap_or_else(|| title_from_slug(slug));
        let date = fm.date.unwrap_or_default();
        let body_clean = strip_leading_duplicate_h1(body, &title);
        let summary = fm
            .summary
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| extract_excerpt(body_clean));
        let image = fm.image.and_then(|u| resolve_blog_image_url(&u));
        posts.push(BlogPostMeta {
            slug: slug.to_string(),
            title,
            date,
            summary,
            author: fm.author.unwrap_or_else(|| "Fortitude Team".to_string()),
            tags: fm.tags,
            image,
            reading_minutes: estimate_reading_minutes(body_clean),
        });
    }
    posts.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| a.slug.cmp(&b.slug)));
    posts
}

/// Reads an allowlisted image asset directly from the mounted `/blog` S3 VFS.
pub fn read_blog_image(rel_path: &str) -> Option<(&'static str, Vec<u8>)> {
    if is_forbidden_rel_path(rel_path) {
        return None;
    }
    let ct = image_content_type(rel_path)?;
    let full = Path::new(&blog_root()).join(rel_path);
    let bytes = fs::read(&full).ok()?;
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return None;
    }
    Some((ct, bytes))
}

/// Renders up to 2 most recent blog posts for the Fortitude Home page (`/`).
pub fn render_home_recent_section(posts: &[BlogPostSummaryRef<'_>]) -> String {
    let mut cards = String::new();
    if posts.is_empty() {
        cards.push_str(
            r#"<div class="blog-empty-card"><p>Engineering announcements, protocol deep-dives, and testnet milestones are published in the Fortitude Blog.</p><a class="text-link" href="/blog/">Visit the Blog</a></div>"#,
        );
    } else {
        cards.push_str(r#"<div class="grid-2 blog-home-grid">"#);
        for post in posts.iter().take(2) {
            let date_disp = if post.date.is_empty() {
                String::new()
            } else {
                format!(
                    r#"<time datetime="{}">{}</time>"#,
                    escape(post.date),
                    escape(&format_display_date(post.date))
                )
            };
            let summary_html = if post.summary.is_empty() {
                String::new()
            } else {
                format!("<p>{}</p>", escape(post.summary))
            };
            write!(
                cards,
                r#"<article class="card blog-home-card">
  <div class="card-code">{date_disp} &middot; {mins} min read</div>
  <h3><a href="/blog/{slug}/">{title}</a></h3>
  {summary_html}
  <a class="text-link" href="/blog/{slug}/">Read post</a>
</article>"#,
                date_disp = date_disp,
                mins = post.reading_minutes,
                slug = escape(post.slug),
                title = escape(post.title),
                summary_html = summary_html
            )
            .unwrap();
        }
        cards.push_str("</div>");
    }
    cards
}

pub struct BlogPostSummaryRef<'a> {
    pub slug: &'a str,
    pub title: &'a str,
    pub date: &'a str,
    pub summary: &'a str,
    pub reading_minutes: usize,
}

impl<'a> From<&'a BlogPostMeta> for BlogPostSummaryRef<'a> {
    fn from(m: &'a BlogPostMeta) -> Self {
        Self {
            slug: &m.slug,
            title: &m.title,
            date: &m.date,
            summary: &m.summary,
            reading_minutes: m.reading_minutes,
        }
    }
}

/// Renders the `/blog/` index page in the Fortitude editorial reader design (always HTML).
pub fn render_blog_index_html(posts: &[BlogPostMeta]) -> String {
    let mut items_html = String::new();
    let mut sidebar_links = String::new();
    if posts.is_empty() {
        items_html.push_str(
            r#"<div class="blog-empty"><p>No blog posts have been published yet. Check back soon for protocol updates, benchmark reports, and testnet announcements.</p></div>"#,
        );
    } else {
        items_html.push_str(r#"<div class="blog-index-list">"#);
        for post in posts {
            let date_fmt = format_display_date(&post.date);
            let date_meta = if post.date.is_empty() {
                format!("{} min read", post.reading_minutes)
            } else {
                format!(
                    r#"<time datetime="{}">{}</time> &middot; {} min read"#,
                    escape(&post.date),
                    escape(&date_fmt),
                    post.reading_minutes
                )
            };
            let tags_html = if post.tags.is_empty() {
                String::new()
            } else {
                let mut t = String::from(r#"<div class="blog-tags">"#);
                for tag in &post.tags {
                    write!(t, r#"<span class="blog-tag">{}</span>"#, escape(tag)).unwrap();
                }
                t.push_str("</div>");
                t
            };
            let summary_html = if post.summary.is_empty() {
                String::new()
            } else {
                format!("<p>{}</p>", escape(&post.summary))
            };
            write!(
                items_html,
                r#"<article class="blog-list-item">
  <div class="blog-item-meta">{date_meta} &middot; {author}</div>
  <h2><a href="/blog/{slug}/">{title}</a></h2>
  {summary_html}
  {tags_html}
  <a class="blog-read-more" href="/blog/{slug}/">Read post &rarr;</a>
</article>"#,
                date_meta = date_meta,
                author = escape(&post.author),
                slug = escape(&post.slug),
                title = escape(&post.title),
                summary_html = summary_html,
                tags_html = tags_html,
            )
            .unwrap();
            write!(
                sidebar_links,
                r#"<a href="/blog/{slug}/">{title}</a>"#,
                slug = escape(&post.slug),
                title = escape(&post.title)
            )
            .unwrap();
        }
        items_html.push_str("</div>");
    }

    let rss_link = r#"<a class="back rss-link" href="/blog/rss.xml"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/></svg><span>RSS Feed</span></a>"#;
    let sidebar_nav = if sidebar_links.is_empty() {
        rss_link.to_string()
    } else {
        format!(
            r#"<details open class="guide-nav"><summary>All Posts</summary><nav aria-label="Blog posts">{sidebar_links}</nav></details>{rss_link}"#
        )
    };

    render_blog_shell(
        "Blog",
        "Fortitude Blog",
        "Engineering updates, protocol architecture notes, testnet milestones, and post-quantum cryptography announcements from the Fortitude team.",
        "blog/",
        None,
        "Fortitude Blog",
        "",
        "",
        &sidebar_nav,
        "",
        "/",
        "← Fortitude Home",
        &items_html,
    )
}

/// Renders a single blog post (`/blog/<slug>/`) strictly as HTML with left-sidebar title TOC,
/// syntax-highlighted code snippets, native MathML, and S3-backed images.
pub fn render_blog_post_html(slug: &str, all_posts: &[BlogPostMeta]) -> Option<String> {
    if !is_valid_slug(slug) {
        return None;
    }
    let full = Path::new(&blog_root()).join(format!("{slug}.md"));
    let bytes = fs::read(&full).ok()?;
    if bytes.len() > MAX_POST_BYTES {
        return None;
    }
    let source = String::from_utf8(bytes).ok()?;
    let (fm, raw_body) = parse_frontmatter(&source);
    let title = fm.title.unwrap_or_else(|| title_from_slug(slug));
    let date_raw = fm.date.unwrap_or_default();
    let author = fm.author.unwrap_or_else(|| "Fortitude Team".to_string());
    let body = strip_leading_duplicate_h1(raw_body, &title);
    let reading_minutes = estimate_reading_minutes(body);
    let description = fm
        .summary
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            let ex = extract_excerpt(body);
            if ex.is_empty() {
                format!("{title} — Fortitude Protocol Blog.")
            } else {
                ex
            }
        });
    let og_image = fm.image.and_then(|u| resolve_blog_image_url(&u));

    let (article_html, toc_links) = render_blog_markdown(body);

    let toc_html = if toc_links.is_empty() {
        format!(
            r##"<details open class="blog-toc"><summary>{}</summary><nav aria-label="Table of contents"><a href="#top" aria-current="page">Top of post</a></nav></details>"##,
            escape(&title)
        )
    } else {
        format!(
            r##"<details open class="blog-toc"><summary>{}</summary><nav aria-label="Table of contents">{toc_links}</nav></details>"##,
            escape(&title)
        )
    };

    let mut posts_nav = String::new();
    for p in all_posts.iter().filter(|p| p.slug != slug).take(12) {
        write!(
            posts_nav,
            r#"<a href="/blog/{}/">{}</a>"#,
            escape(&p.slug),
            escape(&p.title)
        )
        .unwrap();
    }
    let section_nav = if posts_nav.is_empty() {
        String::new()
    } else {
        format!(
            r#"<details open class="guide-nav"><summary>Recent Posts</summary><nav aria-label="Recent blog posts">{posts_nav}</nav></details>"#
        )
    };

    let date_badge = if date_raw.is_empty() {
        String::new()
    } else {
        format!(
            r#"<time class="blog-date-pill" datetime="{}">{}</time>"#,
            escape(&date_raw),
            escape(&format_display_date(&date_raw))
        )
    };
    let category_meta = format!("{} &middot; {} min read", escape(&author), reading_minutes);

    let mut tags_banner = String::new();
    if !fm.tags.is_empty() {
        tags_banner.push_str(r#"<div class="blog-post-tags">"#);
        for t in &fm.tags {
            write!(tags_banner, r#"<span class="blog-tag">{}</span>"#, escape(t)).unwrap();
        }
        tags_banner.push_str("</div>");
    }

    let full_article = format!("{tags_banner}{article_html}");
    let canonical = format!("blog/{slug}/");

    Some(render_blog_shell(
        &title,
        &escape(&title),
        &description,
        &canonical,
        og_image.as_deref(),
        "Blog",
        &date_badge,
        &category_meta,
        &toc_html,
        &section_nav,
        "/blog/",
        "← All blog posts",
        &full_article,
    ))
}

fn render_blog_markdown(input: &str) -> (String, String) {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_MATH;
    let mut events = Vec::new();
    let mut anchors: HashSet<String> = ["top", "article"].into_iter().map(String::from).collect();
    let mut toc = String::new();
    let mut heading: Option<usize> = None;
    let mut heading_label = String::new();
    let mut code_block: Option<(String, String)> = None;
    let mut img_state: Option<(String, String, String)> = None; // (src, title, alt)
    let mut custom_link_stack: Vec<bool> = Vec::new();

    for event in Parser::new_ext(input, options) {
        if let Some((src, title, mut alt)) = img_state.take() {
            match event {
                Event::Text(t) | Event::Code(t) => {
                    alt.push_str(&t);
                    img_state = Some((src, title, alt));
                    continue;
                }
                Event::SoftBreak | Event::HardBreak => {
                    alt.push(' ');
                    img_state = Some((src, title, alt));
                    continue;
                }
                Event::End(TagEnd::Image) => {
                    if let Some(safe_src) = resolve_blog_image_url(&src) {
                        let caption = if title.trim().is_empty() {
                            String::new()
                        } else {
                            format!("<figcaption>{}</figcaption>", escape(title.trim()))
                        };
                        events.push(Event::Html(
                            format!(
                                r#"<figure class="blog-figure"><img src="{}" alt="{}" loading="lazy" decoding="async">{caption}</figure>"#,
                                escape(&safe_src),
                                escape(alt.trim())
                            )
                            .into(),
                        ));
                    }
                    continue;
                }
                _ => {
                    img_state = Some((src, title, alt));
                    continue;
                }
            }
        }

        if let Some((lang, mut buf)) = code_block.take() {
            match event {
                Event::Text(t) => {
                    buf.push_str(&t);
                    code_block = Some((lang, buf));
                    continue;
                }
                Event::End(TagEnd::CodeBlock) => {
                    let cls = if lang.is_empty() {
                        String::new()
                    } else {
                        format!(r#" class="language-{}""#, escape(&lang))
                    };
                    let highlighted = highlight_code(&lang, &buf);
                    events.push(Event::Html(
                        format!("<pre><code{cls}>{highlighted}</code></pre>\n").into(),
                    ));
                    continue;
                }
                other => {
                    code_block = Some((lang, buf));
                    events.push(other);
                    continue;
                }
            }
        }

        if let Event::Start(Tag::CodeBlock(kind)) = &event {
            let lang = match kind {
                CodeBlockKind::Fenced(info) => {
                    info.split_whitespace().next().unwrap_or("").to_string()
                }
                CodeBlockKind::Indented => String::new(),
            };
            code_block = Some((lang, String::new()));
            continue;
        }

        if let Event::Start(Tag::Image {
            dest_url, title, ..
        }) = &event
        {
            img_state = Some((dest_url.to_string(), title.to_string(), String::new()));
            continue;
        }

        match &event {
            Event::Start(Tag::Heading { .. }) => {
                heading = Some(events.len());
                heading_label.clear();
            }
            Event::Text(t) | Event::Code(t) if heading.is_some() => heading_label.push_str(t),
            Event::End(TagEnd::Heading(level)) => {
                if let Some(start) = heading.take() {
                    let stem = heading_label
                        .to_lowercase()
                        .split(|c: char| !c.is_alphanumeric())
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join("-");
                    let stem = if stem.is_empty() { "section" } else { &stem };
                    let mut id = stem.to_string();
                    for i in 2.. {
                        if anchors.insert(id.clone()) {
                            break;
                        }
                        id = format!("{stem}-{i}");
                    }
                    if let Event::Start(Tag::Heading { id: attr, .. }) = &mut events[start] {
                        *attr = Some(id.clone().into());
                    }
                    match *level {
                        HeadingLevel::H2 => {
                            write!(toc, r##"<a href="#{id}">{}</a>"##, escape(&heading_label))
                                .unwrap();
                        }
                        HeadingLevel::H3 => {
                            write!(
                                toc,
                                r##"<a class="toc-sub" href="#{id}">{}</a>"##,
                                escape(&heading_label)
                            )
                            .unwrap();
                        }
                        _ => {}
                    }
                    events.push(Event::InlineHtml(
                        format!(
                            r##"<a class="anchor" href="#{id}" aria-label="Link to {}">#</a>"##,
                            escape(&heading_label)
                        )
                        .into(),
                    ));
                }
            }
            _ => {}
        }

        let safe = match event {
            Event::Html(text) => {
                if is_safe_raw_mathml(&text) {
                    Event::Html(text)
                } else {
                    Event::Text(text)
                }
            }
            Event::InlineHtml(text) => {
                if is_safe_raw_mathml(&text) {
                    Event::InlineHtml(text)
                } else {
                    Event::Text(text)
                }
            }
            Event::InlineMath(latex) => Event::InlineHtml(render_mathml(&latex, false).into()),
            Event::DisplayMath(latex) => Event::InlineHtml(render_mathml(&latex, true).into()),
            Event::Start(Tag::Link {
                link_type,
                dest_url,
                title,
                id,
            }) => {
                let resolved = resolve_blog_link_url(&dest_url);
                if resolved.starts_with('#') {
                    custom_link_stack.push(false);
                    Event::Start(Tag::Link {
                        link_type,
                        dest_url: resolved.into(),
                        title,
                        id,
                    })
                } else {
                    custom_link_stack.push(true);
                    let title_attr = if title.is_empty() {
                        String::new()
                    } else {
                        format!(r#" title="{}""#, escape(&title))
                    };
                    Event::InlineHtml(
                        format!(
                            r#"<a href="{}" target="_blank" rel="noopener noreferrer"{title_attr}>"#,
                            escape(&resolved)
                        )
                        .into(),
                    )
                }
            }
            Event::End(TagEnd::Link) => {
                if custom_link_stack.pop().unwrap_or(false) {
                    Event::InlineHtml("</a>".into())
                } else {
                    Event::End(TagEnd::Link)
                }
            }
            Event::Start(Tag::Table(_)) => {
                events.push(Event::Html(
                    r#"<div class="table-scroll" role="region" aria-label="Scrollable table" tabindex="0">"#
                        .into(),
                ));
                event
            }
            Event::End(TagEnd::Table) => {
                events.push(event);
                Event::Html("</div>".into())
            }
            other => other,
        };
        events.push(safe);
    }

    let mut out = String::new();
    html::push_html(&mut out, events.into_iter());
    (out, toc)
}

#[allow(clippy::too_many_arguments)]
fn render_blog_shell(
    title_plain: &str,
    title_html: &str,
    description: &str,
    canonical_path: &str,
    og_image_rel: Option<&str>,
    label: &str,
    status_html: &str,
    category_html: &str,
    aside_primary: &str,
    aside_secondary: &str,
    back_href: &str,
    back_label: &str,
    article_html: &str,
) -> String {
    let og_image = match og_image_rel {
        Some(u) if u.starts_with("https://") => u.to_string(),
        Some(u) if u.starts_with('/') => format!("https://fortitude.grexie.com{u}"),
        _ => "https://fortitude.grexie.com/og-image.jpg".to_string(),
    };
    format!(
        r##"<!doctype html>
<html lang="en" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title} | Fortitude</title>
  <meta name="description" content="{description}">
  <meta name="theme-color" content="#ffffff">
  <meta property="og:site_name" content="Fortitude">
  <meta property="og:type" content="article">
  <meta property="og:url" content="https://fortitude.grexie.com/{canonical_path}">
  <meta property="og:title" content="{title} | Fortitude">
  <meta property="og:description" content="{description}">
  <meta property="og:image" content="{og_image}">
  <meta property="og:image:alt" content="{title} | Fortitude">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title} | Fortitude">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{og_image}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="64x64" href="/favicon.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="canonical" href="https://fortitude.grexie.com/{canonical_path}">
  <link rel="alternate" type="application/rss+xml" title="Fortitude Blog" href="https://fortitude.grexie.com/blog/rss.xml">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/reader.css?v=9">
  <script defer src="/reader.js?v=2"></script>
</head>
<body class="reader blog-page">
  <a class="skip" href="#article">Skip to content</a>
  <header class="nav">
    <div class="nav-inner">
      <a class="brand" href="/"><img src="/logo.png" alt="" class="brand-logo" width="28" height="28"><span>Fortitude</span></a>
      <nav class="reader-sections" aria-label="Main">
        <a class="catalog is-active" href="/blog/">Blog</a>
        <a class="catalog" href="/specs/">Standards</a>
        <a class="catalog" href="/forlica/">Forlica Reference</a>
        <a class="catalog" href="/rpc/">RPC Reference</a>
        <a class="catalog" href="/engineering/">Engineering</a>
        <a class="catalog" href="https://fortscan.grexie.com">Explorer</a>
        <a class="catalog" href="https://grants.fortitude.grexie.com">Grants</a>
        <a class="catalog" href="https://vesting.fortitude.grexie.com">Vesting</a>
        <a class="catalog" href="https://honeypot.grexie.com">Honeypot</a>
      </nav>
    </div>
    <div class="progress" aria-hidden="true"></div>
  </header>
  <main>
    <div class="mast">
      <div class="measure">
        <div class="identity"><strong>{label}</strong>{status_html}<span class="category">{category_html}</span></div>
        <h1>{title_html}</h1>
      </div>
    </div>
    <div class="measure layout">
      <aside>{aside_primary}{aside_secondary}<a class="back" href="{back_href}">{back_label}</a></aside>
      <!--email_off--><article id="article">{article_html}</article><!--/email_off-->
    </div>
  </main>
  <footer class="measure">
    <a href="/blog/">Blog</a>
    <a href="/blog/rss.xml">RSS</a>
    <a href="/specs/">Standards</a>
    <a href="/forlica/">Forlica Reference</a>
    <a href="/rpc/">RPC Reference</a>
    <a href="/engineering/">Engineering</a>
    <a href="https://fortscan.grexie.com">Explorer</a>
    <a href="https://grants.fortitude.grexie.com">Grants</a>
    <a href="https://vesting.fortitude.grexie.com">Vesting</a>
    <a href="https://honeypot.grexie.com">Honeypot</a>
    <a href="#top">Back to top</a>
  </footer>
</body>
</html>"##,
        title = escape(title_plain),
        title_html = title_html,
        description = escape(description),
        canonical_path = escape(canonical_path),
        og_image = escape(&og_image),
        label = escape(label),
        status_html = status_html,
        category_html = category_html,
        aside_primary = aside_primary,
        aside_secondary = aside_secondary,
        back_href = escape(back_href),
        back_label = escape(back_label),
        article_html = article_html,
    )
}

/// Generates complete `/sitemap.xml` covering ALL site pages and ALL live S3 blog posts.
pub fn render_sitemap_xml(static_paths: &[&str], posts: &[BlogPostMeta]) -> String {
    let mut xml = String::with_capacity(4096 + posts.len() * 160);
    xml.push_str(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
"#,
    );
    for path in static_paths {
        write!(
            xml,
            "  <url><loc>https://fortitude.grexie.com{}</loc></url>\n",
            escape(path)
        )
        .unwrap();
    }
    for post in posts {
        let loc = format!("https://fortitude.grexie.com/blog/{}/", escape(&post.slug));
        if let Some(lastmod) = iso_date_only(&post.date) {
            write!(
                xml,
                "  <url><loc>{loc}</loc><lastmod>{lastmod}</lastmod></url>\n"
            )
            .unwrap();
        } else {
            write!(xml, "  <url><loc>{loc}</loc></url>\n").unwrap();
        }
    }
    xml.push_str("</urlset>\n");
    xml
}

/// Formats an ISO-8601 date (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SSZ`) into RFC 2822 for RSS `<pubDate>`.
fn format_rfc2822_date(raw: &str) -> Option<String> {
    let iso = iso_date_only(raw)?;
    let year: i32 = iso[0..4].parse().ok()?;
    let month: u32 = iso[5..7].parse().ok()?;
    let day: u32 = iso[8..10].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (hour, min, sec) = if raw.len() >= 19
        && (raw.as_bytes()[10] == b'T' || raw.as_bytes()[10] == b' ')
        && raw.as_bytes()[13] == b':'
        && raw.as_bytes()[16] == b':'
    {
        (
            raw[11..13].parse::<u32>().ok().filter(|&v| v < 24).unwrap_or(0),
            raw[14..16].parse::<u32>().ok().filter(|&v| v < 60).unwrap_or(0),
            raw[17..19].parse::<u32>().ok().filter(|&v| v < 60).unwrap_or(0),
        )
    } else {
        (0, 0, 0)
    };
    // Sakamoto's algorithm: 0 = Sunday .. 6 = Saturday
    const T: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let y = if month < 3 { year - 1 } else { year };
    let dow = (y + y / 4 - y / 100 + y / 400 + T[(month - 1) as usize] + day as i32)
        .rem_euclid(7) as usize;
    const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    Some(format!(
        "{}, {:02} {} {:04} {:02}:{:02}:{:02} +0000",
        DAYS[dow],
        day,
        MONTHS[(month - 1) as usize],
        year,
        hour,
        min,
        sec
    ))
}

fn render_post_body_html_for_rss(slug: &str, title: &str) -> Option<String> {
    if !is_valid_slug(slug) {
        return None;
    }
    let full = Path::new(&blog_root()).join(format!("{slug}.md"));
    let bytes = fs::read(&full).ok()?;
    if bytes.len() > MAX_POST_BYTES {
        return None;
    }
    let source = String::from_utf8(bytes).ok()?;
    let (_, raw_body) = parse_frontmatter(&source);
    let body = strip_leading_duplicate_h1(raw_body, title);
    let (html, _) = render_blog_markdown(body);
    // Make site-relative asset & link URLs absolute for feed readers.
    let abs = html
        .replace(r#"src="/blog/"#, r#"src="https://fortitude.grexie.com/blog/"#)
        .replace(r#"href="/blog/"#, r#"href="https://fortitude.grexie.com/blog/"#)
        .replace(r#"href="/specs/"#, r#"href="https://fortitude.grexie.com/specs/"#)
        .replace(r#"href="/forlica/"#, r#"href="https://fortitude.grexie.com/forlica/"#)
        .replace(r#"href="/rpc/"#, r#"href="https://fortitude.grexie.com/rpc/"#);
    Some(abs)
}

/// Generates an RSS 2.0 feed (`/blog/rss.xml`) for all published S3 blog posts (HTML content, never raw `.md`).
pub fn render_blog_rss_xml(posts: &[BlogPostMeta]) -> String {
    let mut xml = String::with_capacity(4096 + posts.len() * 1024);
    xml.push_str(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Fortitude Blog</title>
    <link>https://fortitude.grexie.com/blog/</link>
    <description>Protocol updates, post-quantum cryptography engineering, benchmark notes, and testnet announcements from Fortitude.</description>
    <language>en-us</language>
    <atom:link href="https://fortitude.grexie.com/blog/rss.xml" rel="self" type="application/rss+xml"/>
"#,
    );
    if let Some(latest_date) = posts.first().and_then(|p| format_rfc2822_date(&p.date)) {
        write!(xml, "    <lastBuildDate>{latest_date}</lastBuildDate>\n").unwrap();
    }
    for post in posts.iter().take(50) {
        let link = format!("https://fortitude.grexie.com/blog/{}/", escape(&post.slug));
        xml.push_str("    <item>\n");
        write!(xml, "      <title>{}</title>\n", escape(&post.title)).unwrap();
        write!(xml, "      <link>{link}</link>\n").unwrap();
        write!(xml, "      <guid isPermaLink=\"true\">{link}</guid>\n").unwrap();
        if let Some(pub_date) = format_rfc2822_date(&post.date) {
            write!(xml, "      <pubDate>{pub_date}</pubDate>\n").unwrap();
        }
        if !post.author.is_empty() {
            write!(
                xml,
                "      <dc:creator>{}</dc:creator>\n",
                escape(&post.author)
            )
            .unwrap();
        }
        for tag in &post.tags {
            write!(xml, "      <category>{}</category>\n", escape(tag)).unwrap();
        }
        if !post.summary.is_empty() {
            write!(
                xml,
                "      <description>{}</description>\n",
                escape(&post.summary)
            )
            .unwrap();
        }
        if let Some(html) = render_post_body_html_for_rss(&post.slug, &post.title) {
            let safe_cdata = html.replace("]]>", "]]]]><![CDATA[>");
            write!(
                xml,
                "      <content:encoded><![CDATA[{safe_cdata}]]></content:encoded>\n"
            )
            .unwrap();
        }
        xml.push_str("    </item>\n");
    }
    xml.push_str("  </channel>\n</rss>\n");
    xml
}
