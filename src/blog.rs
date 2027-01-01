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
//!   S3-backed images, optional `index.json` manifest fast-path (avoiding per-request S3 fan-out),
//!   and left-sidebar TOC headed by the post title. All raw HTML in Markdown is escaped as text.

use crate::reader::{
    escape, highlight_code, is_contact_dest, is_safe_mailto, render_contact_button, render_mathml,
    replace_hello_email_in_text, truncate_summary, CONTACT_LINK_SENTINEL,
};
use pulldown_cmark::{
    html, BrokenLink, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd,
};
use std::collections::HashSet;
use std::fmt::Write as _;
use std::fs::{self, File};
use std::io::Read as _;
use std::path::Path;

const MAX_POST_BYTES: usize = 512 * 1024;
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
const MAX_INDEX_BYTES: usize = 256 * 1024;
const MAX_SCAN_POSTS: usize = 200;
const MAX_DIR_ENTRIES: usize = 512;
const MAX_SCAN_TOTAL_BYTES: usize = 8 * 1024 * 1024;
const MAX_RSS_ITEMS: usize = 20;
const MAX_RSS_ITEM_HTML_BYTES: usize = 128 * 1024;
const MAX_RSS_TOTAL_CONTENT_BYTES: usize = 1_536 * 1024;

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
    if url.starts_with("https://")
        || url.starts_with('/')
        || url.starts_with('#')
        || is_safe_mailto(url)
    {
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

/// Minimal zero-dependency JSON parser for optional `<blog_root>/index.json` manifests so listing
/// pages (`/`, `/blog/`, `/sitemap.xml`) perform a single S3 read instead of N+1 full-post reads.
/// Scans UTF-8 `&str` slices in O(N) time without per-byte `from_utf8` re-validation (`DOCS-001`).
fn parse_index_json(raw: &str) -> Option<Vec<BlogPostMeta>> {
    struct JsonCursor<'a> {
        s: &'a str,
        b: &'a [u8],
        i: usize,
    }
    impl<'a> JsonCursor<'a> {
        fn skip_ws(&mut self) {
            while self.i < self.b.len() && self.b[self.i].is_ascii_whitespace() {
                self.i += 1;
            }
        }
        fn peek(&mut self) -> Option<u8> {
            self.skip_ws();
            self.b.get(self.i).copied()
        }
        fn expect(&mut self, ch: u8) -> Option<()> {
            self.skip_ws();
            if self.b.get(self.i) == Some(&ch) {
                self.i += 1;
                Some(())
            } else {
                None
            }
        }
        fn parse_string(&mut self) -> Option<String> {
            self.expect(b'"')?;
            let mut out = String::new();
            while self.i < self.b.len() {
                let plain_start = self.i;
                while self.i < self.b.len() && self.b[self.i] != b'"' && self.b[self.i] != b'\\' {
                    self.i += 1;
                }
                if self.i > plain_start {
                    out.push_str(&self.s[plain_start..self.i]);
                }
                if self.i >= self.b.len() {
                    return None;
                }
                let c = self.b[self.i];
                self.i += 1;
                if c == b'"' {
                    return Some(out);
                }
                // c == b'\\'
                let esc = *self.b.get(self.i)?;
                self.i += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{08}'),
                    b'f' => out.push('\u{0c}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        if self.i + 4 > self.b.len() {
                            return None;
                        }
                        let hex_bytes = &self.b[self.i..self.i + 4];
                        if !hex_bytes.iter().all(|b| b.is_ascii_hexdigit()) {
                            return None;
                        }
                        let hex = &self.s[self.i..self.i + 4];
                        self.i += 4;
                        let code = u16::from_str_radix(hex, 16).ok()?;
                        if let Some(ch) = char::from_u32(code as u32) {
                            out.push(ch);
                        }
                    }
                    _ => return None,
                }
            }
            None
        }
        fn parse_usize(&mut self) -> Option<usize> {
            self.skip_ws();
            let start = self.i;
            while self.i < self.b.len() && self.b[self.i].is_ascii_digit() {
                self.i += 1;
            }
            if self.i == start {
                return None;
            }
            self.s[start..self.i].parse().ok()
        }
        fn skip_value(&mut self, depth: usize) -> Option<()> {
            if depth > 16 {
                return None;
            }
            match self.peek()? {
                b'"' => {
                    self.parse_string()?;
                    Some(())
                }
                b'{' => {
                    self.i += 1;
                    if self.peek() == Some(b'}') {
                        self.i += 1;
                        return Some(());
                    }
                    loop {
                        self.parse_string()?;
                        self.expect(b':')?;
                        self.skip_value(depth + 1)?;
                        match self.peek()? {
                            b',' => self.i += 1,
                            b'}' => {
                                self.i += 1;
                                return Some(());
                            }
                            _ => return None,
                        }
                    }
                }
                b'[' => {
                    self.i += 1;
                    if self.peek() == Some(b']') {
                        self.i += 1;
                        return Some(());
                    }
                    loop {
                        self.skip_value(depth + 1)?;
                        match self.peek()? {
                            b',' => self.i += 1,
                            b']' => {
                                self.i += 1;
                                return Some(());
                            }
                            _ => return None,
                        }
                    }
                }
                b't' if self.b[self.i..].starts_with(b"true") => {
                    self.i += 4;
                    Some(())
                }
                b'f' if self.b[self.i..].starts_with(b"false") => {
                    self.i += 5;
                    Some(())
                }
                b'n' if self.b[self.i..].starts_with(b"null") => {
                    self.i += 4;
                    Some(())
                }
                b'-' | b'0'..=b'9' => {
                    while self.i < self.b.len()
                        && matches!(
                            self.b[self.i],
                            b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9'
                        )
                    {
                        self.i += 1;
                    }
                    Some(())
                }
                _ => None,
            }
        }
    }

    let mut cur = JsonCursor {
        s: raw,
        b: raw.as_bytes(),
        i: 0,
    };
    cur.expect(b'[')?;
    let mut posts = Vec::new();
    if cur.peek() == Some(b']') {
        return Some(posts);
    }
    loop {
        cur.expect(b'{')?;
        let mut slug = None;
        let mut title = None;
        let mut date = String::new();
        let mut summary = String::new();
        let mut author = None;
        let mut tags = Vec::new();
        let mut image = None;
        let mut reading_minutes = 1usize;
        if cur.peek() != Some(b'}') {
            loop {
                let key = cur.parse_string()?;
                cur.expect(b':')?;
                match key.as_str() {
                    "slug" => slug = Some(cur.parse_string()?),
                    "title" => title = Some(cur.parse_string()?),
                    "date" => date = cur.parse_string()?,
                    "summary" => summary = cur.parse_string()?,
                    "author" => author = Some(cur.parse_string()?),
                    "image" => {
                        if cur.peek() == Some(b'n') && cur.b[cur.i..].starts_with(b"null") {
                            cur.i += 4;
                        } else {
                            image = resolve_blog_image_url(&cur.parse_string()?);
                        }
                    }
                    "reading_minutes" => reading_minutes = cur.parse_usize()?.max(1),
                    "tags" => {
                        cur.expect(b'[')?;
                        if cur.peek() != Some(b']') {
                            loop {
                                let t = cur.parse_string()?;
                                if !t.is_empty() {
                                    tags.push(t);
                                }
                                match cur.peek()? {
                                    b',' => cur.i += 1,
                                    b']' => break,
                                    _ => return None,
                                }
                            }
                        }
                        cur.expect(b']')?;
                    }
                    _ => cur.skip_value(0)?,
                }
                match cur.peek()? {
                    b',' => cur.i += 1,
                    b'}' => break,
                    _ => return None,
                }
            }
        }
        cur.expect(b'}')?;
        if let Some(s) = slug.filter(|s| is_valid_slug(s)) {
            let t = title
                .filter(|x| !x.is_empty())
                .unwrap_or_else(|| title_from_slug(&s));
            posts.push(BlogPostMeta {
                slug: s,
                title: t,
                date,
                summary,
                author: author
                    .filter(|x| !x.is_empty())
                    .unwrap_or_else(|| "Fortitude Team".to_string()),
                tags,
                image,
                reading_minutes,
            });
            if posts.len() >= MAX_SCAN_POSTS {
                break;
            }
        }
        match cur.peek()? {
            b',' => cur.i += 1,
            b']' => break,
            _ => return None,
        }
    }
    posts.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| a.slug.cmp(&b.slug)));
    Some(posts)
}

fn read_bounded_bytes(path: &Path, max_bytes: usize) -> Option<Vec<u8>> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || (meta.len() as usize) > max_bytes {
        return None;
    }
    let file = File::open(path).ok()?;
    let mut buf = Vec::with_capacity((meta.len() as usize).min(max_bytes));
    file.take((max_bytes as u64).saturating_add(1))
        .read_to_end(&mut buf)
        .ok()?;
    if buf.len() > max_bytes {
        return None;
    }
    Some(buf)
}

fn read_bounded_string(path: &Path, max_bytes: usize) -> Option<String> {
    let bytes = read_bounded_bytes(path, max_bytes)?;
    String::from_utf8(bytes).ok()
}

fn load_index_manifest(root: &str) -> Option<Vec<BlogPostMeta>> {
    let idx_path = Path::new(root).join("index.json");
    let raw = read_bounded_string(&idx_path, MAX_INDEX_BYTES)?;
    parse_index_json(&raw)
}

fn parse_post_meta_and_body<'a>(slug: &str, source: &'a str) -> (BlogPostMeta, &'a str) {
    let (fm, body) = parse_frontmatter(source);
    let title = fm.title.unwrap_or_else(|| title_from_slug(slug));
    let date = fm.date.unwrap_or_default();
    let body_clean = strip_leading_duplicate_h1(body, &title);
    let summary = fm
        .summary
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| extract_excerpt(body_clean));
    let image = fm.image.and_then(|u| resolve_blog_image_url(&u));
    let meta = BlogPostMeta {
        slug: slug.to_string(),
        title,
        date,
        summary,
        author: fm.author.unwrap_or_else(|| "Fortitude Team".to_string()),
        tags: fm.tags,
        image,
        reading_minutes: estimate_reading_minutes(body_clean),
    };
    (meta, body_clean)
}

/// Checks whether a valid blog post exists without scanning the entire bucket.
pub fn post_exists(slug: &str) -> bool {
    if !is_valid_slug(slug) {
        return false;
    }
    let full = Path::new(&blog_root()).join(format!("{slug}.md"));
    fs::metadata(&full)
        .ok()
        .is_some_and(|m| m.is_file() && (m.len() as usize) <= MAX_POST_BYTES)
}

/// Loads cached post metadata strictly from `<blog_root>/index.json` in O(1) without ever
/// falling back to a directory scan (`DOCS-002`). Used by `/blog/<slug>/` so cache misses do a
/// direct `<slug>.md` read instead of scanning the entire directory.
pub fn load_manifest_posts() -> Option<Vec<BlogPostMeta>> {
    load_index_manifest(&blog_root())
}

/// Lists all valid published blog posts from the mounted S3 bucket, sorted newest-first by `date`.
/// Uses `<blog_root>/index.json` when available to avoid N+1 S3 reads.
pub fn list_posts() -> Vec<BlogPostMeta> {
    list_posts_from_dir(&blog_root())
}

fn list_posts_from_dir(root: &str) -> Vec<BlogPostMeta> {
    if let Some(manifest) = load_index_manifest(root) {
        return manifest;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut posts = Vec::new();
    let mut total_bytes_read = 0usize;
    for entry in entries.take(MAX_DIR_ENTRIES).flatten() {
        if posts.len() >= MAX_SCAN_POSTS || total_bytes_read >= MAX_SCAN_TOTAL_BYTES {
            break;
        }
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
        let remaining = MAX_SCAN_TOTAL_BYTES.saturating_sub(total_bytes_read);
        let full = Path::new(root).join(&name);
        let Some(source) = read_bounded_string(&full, MAX_POST_BYTES.min(remaining)) else {
            continue;
        };
        total_bytes_read = total_bytes_read.saturating_add(source.len());
        let (meta, _) = parse_post_meta_and_body(slug, &source);
        posts.push(meta);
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
    let bytes = read_bounded_bytes(&full, MAX_IMAGE_BYTES)?;
    if bytes.is_empty() {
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
    render_blog_post_html_from_dir(&blog_root(), slug, all_posts)
}

fn render_blog_post_html_from_dir(
    root: &str,
    slug: &str,
    all_posts: &[BlogPostMeta],
) -> Option<String> {
    if !is_valid_slug(slug) {
        return None;
    }
    let full = Path::new(root).join(format!("{slug}.md"));
    let source = read_bounded_string(&full, MAX_POST_BYTES)?;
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
    let mut contact_link: Option<String> = None;
    let mut custom_link_stack: Vec<bool> = Vec::new();
    let mut broken_cb = |bl: BrokenLink<'_>| {
        if bl.reference.trim().eq_ignore_ascii_case("contact") {
            Some((
                CONTACT_LINK_SENTINEL.into(),
                "Start a new Grexie Support chat for this page".into(),
            ))
        } else {
            None
        }
    };

    for event in Parser::new_with_broken_link_callback(input, options, Some(&mut broken_cb)) {
        if let Some(mut clabel) = contact_link.take() {
            match event {
                Event::Text(t) | Event::Code(t) => {
                    clabel.push_str(&t);
                    contact_link = Some(clabel);
                    continue;
                }
                Event::SoftBreak | Event::HardBreak => {
                    clabel.push(' ');
                    contact_link = Some(clabel);
                    continue;
                }
                Event::End(TagEnd::Link) => {
                    events.push(Event::InlineHtml(render_contact_button(&clabel).into()));
                    continue;
                }
                _ => {
                    contact_link = Some(clabel);
                    continue;
                }
            }
        }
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

        // Escape ALL raw HTML/MathML in Markdown unconditionally as literal text (DOCS-003).
        // Native MathML is produced solely via pulldown-cmark LaTeX `$...$` / `$$...$$` -> `render_mathml`.
        let safe = match event {
            Event::Html(text) | Event::InlineHtml(text) => Event::Text(text),
            Event::InlineMath(latex) => Event::InlineHtml(render_mathml(&latex, false).into()),
            Event::DisplayMath(latex) => Event::InlineHtml(render_mathml(&latex, true).into()),
            Event::Start(Tag::Link {
                link_type,
                dest_url,
                title,
                id,
            }) => {
                if is_contact_dest(&dest_url) {
                    contact_link = Some(String::new());
                    continue;
                }
                let resolved = resolve_blog_link_url(&dest_url);
                if resolved.starts_with('#') || resolved.starts_with("mailto:") {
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
            Event::Text(ref t) if custom_link_stack.is_empty() => {
                if let Some(replaced) = replace_hello_email_in_text(t) {
                    Event::InlineHtml(replaced.into())
                } else {
                    event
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
  <link rel="stylesheet" href="/reader.css?v=11">
  <script src="/console-guard.js"></script>
  <script defer src="/reader.js?v=4"></script>
  <script defer src="/posthog.js"></script>
  <script defer src="https://hello.grexie.com/support.js"></script>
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
        <a class="catalog" href="https://bounty.fortitude.grexie.com">Bug Bounty</a>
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
    <a href="/quickstart">Quickstart</a>
    <a href="/blog/">Blog</a>
    <a href="/blog/rss.xml">RSS</a>
    <a href="/specs/">Standards</a>
    <a href="/forlica/">Forlica Reference</a>
    <a href="/rpc/">RPC Reference</a>
    <a href="/engineering/">Engineering</a>
    <a href="https://fortscan.grexie.com">Explorer</a>
    <a href="https://grants.fortitude.grexie.com">Grants</a>
    <a href="https://vesting.fortitude.grexie.com">Vesting</a>
    <a href="https://bounty.fortitude.grexie.com">Security Bounties</a>
    <a href="https://honeypot.grexie.com">Honeypot</a>
    <a href="#top">Back to top</a>
  </footer>
</body>
</html>"##,
        title = escape(&title_plain.replace('—', "-")),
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

fn strip_xml_illegal_c0(s: &str) -> String {
    if !s.bytes().any(|b| b < 0x20 && !matches!(b, b'\t' | b'\n' | b'\r')) {
        return s.to_string();
    }
    s.chars()
        .filter(|&c| {
            let u = c as u32;
            u >= 0x20 || matches!(u, 0x09 | 0x0A | 0x0D)
        })
        .collect()
}

fn escape_xml(s: &str) -> String {
    escape(&strip_xml_illegal_c0(s))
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
            escape_xml(path)
        )
        .unwrap();
    }
    for post in posts {
        let loc = format!("https://fortitude.grexie.com/blog/{}/", escape_xml(&post.slug));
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

fn absolutize_tag_root_relative_attrs(tag: &str) -> String {
    let mut out = String::with_capacity(tag.len() + 32);
    let bytes = tag.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let prev_is_ws = i > 0 && bytes[i - 1].is_ascii_whitespace();
        let matched = if prev_is_ws && tag[i..].starts_with(r#"href="/"#) {
            Some((r#"href="/"#, r#"href="https://fortitude.grexie.com/"#))
        } else if prev_is_ws && tag[i..].starts_with(r#"src="/"#) {
            Some((r#"src="/"#, r#"src="https://fortitude.grexie.com/"#))
        } else {
            None
        };
        if let Some((prefix, replacement)) = matched {
            let after_slash = i + prefix.len();
            // Do not rewrite protocol-relative URLs like `href="//..."`.
            if bytes.get(after_slash) != Some(&b'/') {
                out.push_str(replacement);
                i = after_slash;
                continue;
            }
        }
        let ch = tag[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn absolutize_rss_html(html: String) -> String {
    // Rewrite root-relative src="/..." and href="/..." attributes only inside HTML tags
    // outside `<pre>...</pre>` and `<code>...</code>` so code snippets are never mutated (`DOCS-003`/`DOCS-005`).
    let mut out = String::with_capacity(html.len() + 64);
    let mut i = 0usize;
    let bytes = html.as_bytes();
    let mut code_depth = 0usize;
    let mut pre_depth = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'<' {
            let Some(rel_end) = html[i..].find('>') else {
                out.push_str(&html[i..]);
                break;
            };
            let tag = &html[i..i + rel_end + 1];
            let inner = tag[1..tag.len() - 1].trim_start();
            let lower_prefix: String = inner
                .chars()
                .take(8)
                .map(|c| c.to_ascii_lowercase())
                .collect();
            if lower_prefix.starts_with("code")
                && matches!(inner.as_bytes().get(4), None | Some(b' ') | Some(b'\t') | Some(b'\n') | Some(b'/'))
            {
                code_depth += 1;
                out.push_str(tag);
            } else if lower_prefix.starts_with("/code") {
                code_depth = code_depth.saturating_sub(1);
                out.push_str(tag);
            } else if lower_prefix.starts_with("pre")
                && matches!(inner.as_bytes().get(3), None | Some(b' ') | Some(b'\t') | Some(b'\n') | Some(b'/'))
            {
                pre_depth += 1;
                out.push_str(tag);
            } else if lower_prefix.starts_with("/pre") {
                pre_depth = pre_depth.saturating_sub(1);
                out.push_str(tag);
            } else if code_depth == 0 && pre_depth == 0 {
                out.push_str(&absolutize_tag_root_relative_attrs(tag));
            } else {
                out.push_str(tag);
            }
            i += rel_end + 1;
        } else {
            let next_lt = html[i..].find('<').map(|p| i + p).unwrap_or(bytes.len());
            out.push_str(&html[i..next_lt]);
            i = next_lt;
        }
    }
    out
}

fn render_post_body_html_for_rss(root: &str, slug: &str, title: &str) -> Option<String> {
    if !is_valid_slug(slug) {
        return None;
    }
    let full = Path::new(root).join(format!("{slug}.md"));
    let source = read_bounded_string(&full, MAX_POST_BYTES)?;
    let (_, raw_body) = parse_frontmatter(&source);
    let body = strip_leading_duplicate_h1(raw_body, title);
    let (html, _) = render_blog_markdown(body);
    Some(absolutize_rss_html(html))
}

fn render_rss_from_items(items: &[(BlogPostMeta, Option<String>)]) -> String {
    let mut xml = String::with_capacity(4096 + items.len().min(MAX_RSS_ITEMS) * 1024);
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
    if let Some(latest_date) = items.first().and_then(|(p, _)| format_rfc2822_date(&p.date)) {
        write!(xml, "    <lastBuildDate>{latest_date}</lastBuildDate>\n").unwrap();
    }
    let mut content_bytes_used = 0usize;
    for (post, body_html) in items.iter().take(MAX_RSS_ITEMS) {
        let link = format!("https://fortitude.grexie.com/blog/{}/", escape_xml(&post.slug));
        xml.push_str("    <item>\n");
        write!(xml, "      <title>{}</title>\n", escape_xml(&post.title)).unwrap();
        write!(xml, "      <link>{link}</link>\n").unwrap();
        write!(xml, "      <guid isPermaLink=\"true\">{link}</guid>\n").unwrap();
        if let Some(pub_date) = format_rfc2822_date(&post.date) {
            write!(xml, "      <pubDate>{pub_date}</pubDate>\n").unwrap();
        }
        if !post.author.is_empty() {
            write!(
                xml,
                "      <dc:creator>{}</dc:creator>\n",
                escape_xml(&post.author)
            )
            .unwrap();
        }
        for tag in &post.tags {
            write!(xml, "      <category>{}</category>\n", escape_xml(tag)).unwrap();
        }
        if !post.summary.is_empty() {
            write!(
                xml,
                "      <description>{}</description>\n",
                escape_xml(&post.summary)
            )
            .unwrap();
        }
        if let Some(html) = body_html {
            if html.len() <= MAX_RSS_ITEM_HTML_BYTES
                && content_bytes_used + html.len() <= MAX_RSS_TOTAL_CONTENT_BYTES
            {
                let safe_cdata = strip_xml_illegal_c0(html).replace("]]>", "]]]]><![CDATA[>");
                content_bytes_used += safe_cdata.len();
                write!(
                    xml,
                    "      <content:encoded><![CDATA[{safe_cdata}]]></content:encoded>\n"
                )
                .unwrap();
            }
        }
        xml.push_str("    </item>\n");
    }
    xml.push_str("  </channel>\n</rss>\n");
    xml
}

/// Single-pass, memory-bounded RSS 2.0 renderer reading each `.md` file at most once (DOCS-011).
pub fn render_blog_rss_xml_from_fs() -> String {
    render_blog_rss_xml_from_dir(&blog_root())
}

fn render_blog_rss_xml_from_dir(root: &str) -> String {
    if let Some(manifest) = load_index_manifest(root) {
        let mut items = Vec::with_capacity(manifest.len().min(MAX_RSS_ITEMS));
        let mut content_bytes_used = 0usize;
        for post in manifest.into_iter().take(MAX_RSS_ITEMS) {
            let html = if content_bytes_used < MAX_RSS_TOTAL_CONTENT_BYTES {
                render_post_body_html_for_rss(root, &post.slug, &post.title).filter(|h| {
                    if h.len() <= MAX_RSS_ITEM_HTML_BYTES
                        && content_bytes_used + h.len() <= MAX_RSS_TOTAL_CONTENT_BYTES
                    {
                        content_bytes_used += h.len();
                        true
                    } else {
                        false
                    }
                })
            } else {
                None
            };
            items.push((post, html));
        }
        return render_rss_from_items(&items);
    }

    let Ok(entries) = fs::read_dir(root) else {
        return render_rss_from_items(&[]);
    };
    let mut top: Vec<(BlogPostMeta, String)> = Vec::new();
    let mut scanned = 0usize;
    let mut total_bytes_read = 0usize;
    for entry in entries.take(MAX_DIR_ENTRIES).flatten() {
        if scanned >= MAX_SCAN_POSTS || total_bytes_read >= MAX_SCAN_TOTAL_BYTES {
            break;
        }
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
        let remaining = MAX_SCAN_TOTAL_BYTES.saturating_sub(total_bytes_read);
        let full = Path::new(root).join(&name);
        let Some(source) = read_bounded_string(&full, MAX_POST_BYTES.min(remaining)) else {
            continue;
        };
        total_bytes_read = total_bytes_read.saturating_add(source.len());
        scanned += 1;
        let (meta, body_clean) = parse_post_meta_and_body(slug, &source);
        top.push((meta, body_clean.to_string()));
        top.sort_by(|(a, _), (b, _)| b.date.cmp(&a.date).then_with(|| a.slug.cmp(&b.slug)));
        if top.len() > MAX_RSS_ITEMS {
            top.truncate(MAX_RSS_ITEMS);
        }
    }

    let mut items = Vec::with_capacity(top.len());
    let mut content_bytes_used = 0usize;
    for (meta, body) in top {
        let html = if content_bytes_used < MAX_RSS_TOTAL_CONTENT_BYTES {
            let (rendered, _) = render_blog_markdown(&body);
            let abs = absolutize_rss_html(rendered);
            if abs.len() <= MAX_RSS_ITEM_HTML_BYTES
                && content_bytes_used + abs.len() <= MAX_RSS_TOTAL_CONTENT_BYTES
            {
                content_bytes_used += abs.len();
                Some(abs)
            } else {
                None
            }
        } else {
            None
        };
        items.push((meta, html));
    }
    render_rss_from_items(&items)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_html_and_mathml_xss_vectors_are_escaped() {
        let vectors = [
            "<math/onclick=alert(1)>x</math>",
            r#"<mi id="x"onclick=alert(1)>x</mi>"#,
            "<math\ronload=alert(1)>x</math>",
            r#"<math style = "background:url(javascript:alert(1))">x</math>"#,
            r#"<math href = "javascript:alert(1)">x</math>"#,
            r#"<annotation-xml encoding="text/html"><script>alert(1)</script></annotation-xml>"#,
            "<script>alert(1)</script>",
        ];
        for payload in vectors {
            let (html, _) = render_blog_markdown(payload);
            assert!(
                !html.contains("<script")
                    && !html.contains("<math")
                    && !html.contains("<mi ")
                    && !html.contains("<annotation-xml"),
                "raw tag leaked for payload `{payload}`: {html}"
            );
            assert!(
                html.contains("&lt;"),
                "expected escaped HTML entities for `{payload}`: {html}"
            );
        }
    }

    #[test]
    fn native_latex_math_still_renders_safe_mathml() {
        let (html, _) = render_blog_markdown("Inline $a < b$ and display:\n\n$$x > y$$\n");
        assert!(html.contains("<math"), "expected native <math> output: {html}");
        assert!(html.contains("&lt;") && html.contains("&gt;"), "expected escaped operators: {html}");
        assert!(!html.contains("<mo><</mo>") && !html.contains("</mro>"), "malformed MathML: {html}");
    }

    #[test]
    fn blog_links_allow_strict_mailto_and_block_dangerous_schemes() {
        let (html, _) = render_blog_markdown("[Security](mailto:security@grexie.com) [Bad](javascript:alert(1)) [Inject](mailto:a@b.com?body=x)");
        assert!(html.contains(r#"href="mailto:security@grexie.com""#), "missing mailto: {html}");
        assert!(!html.contains(r#"href="mailto:security@grexie.com" target="_blank""#), "mailto should not open blank tab: {html}");
        assert!(!html.contains("javascript:"), "js URI leaked: {html}");
        assert!(!html.contains("body=x"), "mailto query header leaked: {html}");
    }

    #[test]
    fn blog_contact_helper_and_hello_email_render_support_button() {
        let (html, _) = render_blog_markdown(
            "Questions? [contact] or [Chat with us][contact] or [Reach out](contact). Or hello@grexie.com / [hello@grexie.com](mailto:hello@grexie.com). Literal `[contact]` and `hello@grexie.com`.",
        );
        assert!(html.contains(r#"data-grexie-support-action="new-chat""#), "missing support button: {html}");
        assert!(html.contains(">Contact us</button>"), "missing default label: {html}");
        assert!(html.contains(">Chat with us</button>"), "missing custom reference label: {html}");
        assert!(html.contains(">Reach out</button>"), "missing custom inline label: {html}");
        assert!(!html.contains("mailto:hello@grexie.com"), "mailto:hello@grexie.com must be replaced: {html}");
        assert!(html.contains("<code>[contact]</code>"), "inline code [contact] must stay literal: {html}");
        assert!(html.contains("<code>hello@grexie.com</code>"), "inline code email must stay literal: {html}");
    }

    #[test]
    fn index_manifest_and_bounded_rss_handle_large_archives() {
        let dir = std::env::temp_dir().join(format!("fort_blog_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let filler = "word ".repeat(20_000);
        for i in 0..35 {
            let slug = format!("post-{i:02}");
            let content = format!(
                "---\ntitle: Post {i}\ndate: 2026-01-{:02}\nsummary: Summary {i}\n---\n\n# Post {i}\n\n<math/onclick=alert(1)>x</math>\n\n{filler}\n",
                (i % 28) + 1
            );
            fs::write(dir.join(format!("{slug}.md")), content).unwrap();
        }
        let rss = render_blog_rss_xml_from_dir(dir.to_str().unwrap());
        let item_count = rss.matches("<item>").count();
        assert_eq!(item_count, MAX_RSS_ITEMS, "RSS must cap items at {MAX_RSS_ITEMS}");
        assert!(
            rss.len() <= MAX_RSS_TOTAL_CONTENT_BYTES + 64 * 1024,
            "RSS exceeded bounded budget: {} bytes",
            rss.len()
        );
        assert!(!rss.contains("<math/onclick"), "XSS leaked into RSS CDATA!");

        let manifest = r#"[
          {"slug":"post-01","title":"Manifest Post","date":"2026-05-01","summary":"Fast read","author":"Fortitude Team","tags":["zk","pq"],"reading_minutes":4}
        ]"#;
        fs::write(dir.join("index.json"), manifest).unwrap();
        let parsed = load_index_manifest(dir.to_str().unwrap()).expect("manifest parsed");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].slug, "post-01");
        assert_eq!(parsed[0].tags, vec!["zk", "pq"]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn docs001_parse_index_json_handles_large_multibyte_utf8_in_linear_time() {
        let mut arr = String::from("[");
        for i in 0..200 {
            if i > 0 {
                arr.push(',');
            }
            let title = "Fortitude Post — éàü🚀日本語 ".repeat(20);
            let summary = "Summary with unicode 🔒 and details ".repeat(15);
            write!(
                arr,
                r#"{{"slug":"post-{i:03}","title":"{title} {i}","date":"2026-06-{:02}","summary":"{summary}","author":"Grexie","tags":["zk","pq"],"reading_minutes":5}}"#,
                (i % 28) + 1
            )
            .unwrap();
        }
        arr.push(']');
        assert!(arr.len() > 128 * 1024);
        let posts = parse_index_json(&arr).expect("200 multibyte posts parsed");
        assert_eq!(posts.len(), 200);
        assert!(posts[0].title.contains("🚀日本語"));
    }

    #[test]
    fn docs003_xml_c0_control_chars_bounded_reads_and_rss_code_preservation() {
        let dir = std::env::temp_dir().join(format!("fort_blog_docs003_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // >8 MiB mock file must be rejected by read_bounded_bytes without OOM
        let oversized = dir.join("huge.png");
        {
            use std::io::Write;
            let mut f = File::create(&oversized).unwrap();
            f.write_all(&vec![0u8; MAX_IMAGE_BYTES + 1024]).unwrap();
        }
        assert!(read_bounded_bytes(&oversized, MAX_IMAGE_BYTES).is_none());

        // C0 control bytes in title/summary/body must be stripped from XML output
        let items = vec![(
            BlogPostMeta {
                slug: "c0-test".into(),
                title: "Bad\x00Title\x07Here".into(),
                date: "2026-12-30".into(),
                summary: "Sum\x0bMary\x1fEnd".into(),
                author: "Team\x01".into(),
                tags: vec!["tag\x02".into()],
                image: None,
                reading_minutes: 1,
            },
            Some("<p>Hello\x00 <a href=\"/blog/foo/\">link</a> <code>href=\"/blog/bar/\"</code></p>".into()),
        )];
        let rss = render_rss_from_items(&items);
        assert!(!rss.bytes().any(|b| b < 0x20 && !matches!(b, b'\t' | b'\n' | b'\r')));

        let abs = absolutize_rss_html(
            r##"<p><a href="/blog/a/">A</a> <a href="/quickstart">QS</a> <a href="/engineering/faucet/">Faucet</a> <a href="/tx/0xabc">Tx</a> <a href="/specs/FIP-100.md">Spec</a> <a href="https://example.com/x">Ext</a> <a href="//cdn.example/x">Proto</a> <a href="#top">Top</a> <img src="/blog/img.png" alt="x"> and <code>href="/quickstart"</code> and <pre><code>src="/blog/c.png"</code></pre></p>"##.to_string(),
        );
        assert!(abs.contains(r#"href="https://fortitude.grexie.com/blog/a/""#));
        assert!(abs.contains(r#"href="https://fortitude.grexie.com/quickstart""#));
        assert!(abs.contains(r#"href="https://fortitude.grexie.com/engineering/faucet/""#));
        assert!(abs.contains(r#"href="https://fortitude.grexie.com/tx/0xabc""#));
        assert!(abs.contains(r#"href="https://fortitude.grexie.com/specs/FIP-100.md""#));
        assert!(abs.contains(r#"src="https://fortitude.grexie.com/blog/img.png""#));
        assert!(abs.contains(r#"href="https://example.com/x""#));
        assert!(abs.contains(r#"href="//cdn.example/x""#));
        assert!(abs.contains(r##"href="#top""##));
        assert!(abs.contains(r#"<code>href="/quickstart"</code>"#));
        assert!(abs.contains(r#"<pre><code>src="/blog/c.png"</code></pre>"#));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn docs001_and_docs002_blog_math_and_bounded_vfs_lookup() {
        // DOCS-001 via blog markdown pipeline
        let payloads = [
            r"$\left( a \middle\vert b \right)$",
            r"$\left( a \middle\Vert b \right)$",
            r"$\left( a \middle\langlefoo b \right)$",
            r"$\left( a \middle\|' b \right)$",
        ];
        for p in payloads {
            let (html, _) = render_blog_markdown(p);
            assert!(html.contains("<code>"), "unsafe blog math did not fall back: {p} -> {html}");
        }
        let huge_sqrt = format!("${}x$", r"\sqrt".repeat(500));
        let (sqrt_html, _) = render_blog_markdown(&huge_sqrt);
        assert!(sqrt_html.contains("<code>"));
        let huge_mat = format!("$$\n\\begin{{matrix}}{}\\end{{matrix}}\n$$", "a ".repeat(4000));
        let (mat_html, _) = render_blog_markdown(&huge_mat);
        assert!(mat_html.contains("<code>"));

        // DOCS-002: bounded read_dir entry cap, total scan bytes cap, and O(1) direct slug render
        let dir = std::env::temp_dir().join(format!("fort_blog_docs002_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for i in 0..700 {
            fs::write(dir.join(format!("junk-{i:04}.txt")), "x").unwrap();
        }
        fs::write(
            dir.join("target-post.md"),
            "---\ntitle: Direct Lookup\ndate: 2026-06-01\n---\n\nHello direct O(1) post.\n",
        )
        .unwrap();
        // Direct render succeeds in O(1) even with no index.json and 700 junk files
        let rendered = render_blog_post_html_from_dir(dir.to_str().unwrap(), "target-post", &[])
            .expect("direct post render must succeed without index.json");
        assert!(rendered.contains("Direct Lookup") && rendered.contains("Hello direct O(1) post."));

        // Directory scan respects MAX_DIR_ENTRIES and MAX_SCAN_TOTAL_BYTES cleanly
        let list_dir = std::env::temp_dir().join(format!("fort_blog_docs002_bytes_{}", std::process::id()));
        let _ = fs::remove_dir_all(&list_dir);
        fs::create_dir_all(&list_dir).unwrap();
        let big_body = "x".repeat(450 * 1024);
        for i in 0..30 {
            fs::write(
                list_dir.join(format!("big-{i:02}.md")),
                format!("---\ntitle: Big {i}\ndate: 2026-06-01\n---\n\n{big_body}\n"),
            )
            .unwrap();
        }
        let posts = list_posts_from_dir(list_dir.to_str().unwrap());
        assert!(
            posts.len() <= (MAX_SCAN_TOTAL_BYTES / (450 * 1024)) + 1,
            "list_posts_from_dir must enforce MAX_SCAN_TOTAL_BYTES budget, got {} posts",
            posts.len()
        );

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&list_dir);
    }
}
