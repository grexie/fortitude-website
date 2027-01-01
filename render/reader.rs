//! Compile the standards into self-contained HTML. No Markdown parser ships in Wasm.
use pulldown_cmark::{
    html, BrokenLink, CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd,
};
use std::collections::HashSet;
use std::fmt::Write;

pub(crate) const CONTACT_LINK_SENTINEL: &str = "grexie-support:new-chat";
const CONTACT_DEFAULT_LABEL: &str = "Contact us";

pub(crate) fn is_hello_mailto(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.eq_ignore_ascii_case("mailto:hello@grexie.com")
}

pub(crate) fn is_contact_dest(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.eq_ignore_ascii_case(CONTACT_LINK_SENTINEL)
        || trimmed.eq_ignore_ascii_case("contact")
        || is_hello_mailto(trimmed)
}

pub(crate) fn render_contact_button(raw_label: &str) -> String {
    let trimmed = raw_label.trim();
    let label = if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("contact")
        || trimmed.eq_ignore_ascii_case("hello@grexie.com")
    {
        CONTACT_DEFAULT_LABEL
    } else {
        trimmed
    };
    format!(
        r#"<button type="button" class="grexie-contact-btn" data-grexie-support-action="new-chat" aria-label="Start a new Grexie Support chat for this page">{}</button>"#,
        escape(label)
    )
}

/// Replaces plain-text `hello@grexie.com` occurrences (case-insensitive) with the Grexie Support
/// contact button, returning `Some(html)` when at least one replacement occurred.
pub(crate) fn replace_hello_email_in_text(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let needle = "hello@grexie.com";
    if !lower.contains(needle) {
        return None;
    }
    let mut out = String::with_capacity(text.len() + 128);
    let mut pos = 0usize;
    while let Some(rel) = lower[pos..].find(needle) {
        let idx = pos + rel;
        let end = idx + needle.len();
        let prev_is_email_char = idx > 0
            && text.as_bytes()[idx - 1].is_ascii_alphanumeric();
        let next_is_email_char = end < text.len()
            && text.as_bytes()[end].is_ascii_alphanumeric();
        if prev_is_email_char || next_is_email_char {
            out.push_str(&escape(&text[pos..end]));
        } else {
            out.push_str(&escape(&text[pos..idx]));
            out.push_str(&render_contact_button(CONTACT_DEFAULT_LABEL));
        }
        pos = end;
    }
    out.push_str(&escape(&text[pos..]));
    Some(out)
}

pub(crate) fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Strictly validates a plain `mailto:<local>@<domain>` URI (no query headers, whitespace, or control chars).
pub(crate) fn is_safe_mailto(url: &str) -> bool {
    let Some(addr) = url.strip_prefix("mailto:") else {
        return false;
    };
    if addr.is_empty() || addr.len() > 254 {
        return false;
    }
    let Some((local, domain)) = addr.split_once('@') else {
        return false;
    };
    if local.is_empty()
        || domain.is_empty()
        || domain.contains('@')
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return false;
    }
    let local_ok = local
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'+' | b'-'));
    let domain_ok = domain.split('.').all(|label| {
        !label.is_empty()
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    });
    local_ok && domain_ok
}

// Only published links, local references, strict mailto: addresses, and HTTPS URLs. Render source HTML literally.
fn href(url: &str, section_root: &str) -> String {
    let url = url.trim();
    if url.is_empty()
        || url
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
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
    let mut current = url;
    let mut stripped_parent = false;
    loop {
        if let Some(rest) = current.strip_prefix("../") {
            stripped_parent = true;
            current = rest;
        } else if let Some(rest) = current.strip_prefix("./") {
            current = rest;
        } else {
            break;
        }
    }
    if current.is_empty()
        || current.starts_with('/')
        || current.starts_with("//")
        || current.contains('\\')
        || current.contains(':')
        || current.contains("..")
    {
        return "#".into();
    }
    if stripped_parent {
        format!("/{current}")
    } else {
        format!("{section_root}{current}")
    }
}

struct Document<'a> {
    files: &'a [String],
    section_root: &'a str,
    anchors: HashSet<String>,
    contents: String,
}

impl Document<'_> {
    fn inline(&mut self, input: &str) -> String {
        let html = self.markdown(input);
        let s = html.trim();
        s.strip_prefix("<p>")
            .and_then(|s| s.strip_suffix("</p>"))
            .unwrap_or(s)
            .to_string()
    }

    fn markdown(&mut self, input: &str) -> String {
        let options = Options::ENABLE_TABLES
            | Options::ENABLE_STRIKETHROUGH
            | Options::ENABLE_TASKLISTS
            | Options::ENABLE_MATH;
        let mut events = Vec::new();
        let mut linked = false;
        let mut contact_link: Option<String> = None;
        let mut heading = None;
        let mut label = String::new();
        let mut code_block: Option<(String, String)> = None;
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
                        linked = false;
                        events.push(Event::InlineHtml(render_contact_button(&clabel).into()));
                        continue;
                    }
                    _ => {
                        contact_link = Some(clabel);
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
                            format!(" class=\"language-{}\"", escape(&lang))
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
            match &event {
                Event::Start(Tag::Heading { .. }) => {
                    heading = Some(events.len());
                    label.clear();
                }
                Event::Text(t) | Event::Code(t) if heading.is_some() => label.push_str(t),
                Event::End(TagEnd::Heading(level)) => {
                    let start = heading.take().unwrap();
                    let stem = label
                        .to_lowercase()
                        .split(|c: char| !c.is_alphanumeric())
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join("-");
                    let stem = if stem.is_empty() { "section" } else { &stem };
                    let mut id = stem.to_string();
                    for i in 2.. {
                        if self.anchors.insert(id.clone()) {
                            break;
                        }
                        id = format!("{stem}-{i}");
                    }
                    if let Event::Start(Tag::Heading { id: attr, .. }) = &mut events[start] {
                        *attr = Some(id.clone().into());
                    }
                    if *level == HeadingLevel::H2 {
                        write!(self.contents, "<a href=\"#{id}\">{}</a>", escape(&label)).unwrap();
                    }
                    events.push(Event::InlineHtml(
                        format!(
                            "<a class=\"anchor\" href=\"#{id}\" aria-label=\"Link to {}\">#</a>",
                            escape(&label)
                        )
                        .into(),
                    ));
                }
                _ => {}
            }
            let safe = match event {
                Event::Html(text) | Event::InlineHtml(text) => Event::Text(text),
                Event::InlineMath(latex) => {
                    let rendered = render_mathml(&latex, false);
                    Event::InlineHtml(rendered.into())
                }
                Event::DisplayMath(latex) => {
                    let rendered = render_mathml(&latex, true);
                    Event::InlineHtml(rendered.into())
                }
                Event::Start(Tag::Link {
                    link_type,
                    dest_url,
                    title,
                    id,
                }) => {
                    linked = true;
                    if is_contact_dest(&dest_url) {
                        contact_link = Some(String::new());
                        continue;
                    }
                    Event::Start(Tag::Link {
                        link_type,
                        dest_url: href(&dest_url, self.section_root).into(),
                        title,
                        id,
                    })
                }
                Event::End(TagEnd::Link) => {
                    linked = false;
                    event
                }
                Event::Text(ref t) if !linked => {
                    if let Some(replaced) = replace_hello_email_in_text(t) {
                        Event::InlineHtml(replaced.into())
                    } else {
                        event
                    }
                }
                Event::Start(Tag::Image { .. }) | Event::End(TagEnd::Image) => continue,
                Event::Code(ref code)
                    if !linked && (code.starts_with("FIP-") || code.starts_with("FRC-")) =>
                {
                    let file = format!("specs/{code}.md");
                    if self.files.contains(&file) {
                        Event::InlineHtml(
                            format!(
                                "<a class=\"ref\" href=\"/{file}\"><code>{}</code></a>",
                                escape(code)
                            )
                            .into(),
                        )
                    } else {
                        event
                    }
                }
                Event::Start(Tag::Table(_)) => {
                    events.push(Event::Html("<div class=\"table-scroll\" role=\"region\" aria-label=\"Scrollable table\" tabindex=\"0\">".into()));
                    event
                }
                Event::End(TagEnd::Table) => {
                    events.push(event);
                    Event::Html("</div>".into())
                }
                _ => event,
            };
            events.push(safe);
        }
        let mut out = String::new();
        html::push_html(&mut out, events.into_iter());
        out
    }
}

pub fn render(source: &str, path: &str, files: &[String], version: &str) -> String {
    let stripped = if let Some(rest) = source.strip_prefix("---\n") {
        rest.split_once("\n---\n")
            .map(|(_, after)| after.trim_start())
            .unwrap_or(source)
    } else {
        source
    };
    let (title, body) = stripped.split_once('\n').expect("document title");
    let title = title
        .trim_end()
        .strip_prefix("# ")
        .expect("level-one heading");
    let name = path.rsplit('/').next().unwrap().trim_end_matches(".md");
    let proposal = name.starts_with("FIP-") || name.starts_with("FRC-");
    let (section_root, section_key) = if path.starts_with("forlica/") {
        ("/forlica/", "forlica")
    } else if path.starts_with("rpc/") {
        ("/rpc/", "rpc")
    } else if path.starts_with("skill/") {
        ("/skill/", "skill")
    } else if path.starts_with("specs/") {
        ("/specs/", "specs")
    } else {
        ("/", "specs")
    };
    let mut doc = Document {
        files,
        section_root,
        contents: String::new(),
        anchors: ["top", "article"].into_iter().map(String::from).collect(),
    };
    let mut body = body.trim_start();
    let mut category = String::new();
    let mut status = String::new();
    let mut fields = String::new();
    if proposal {
        while let Some((line, rest)) = body.split_once('\n') {
            let Some((key, value)) = line.strip_prefix("- **").and_then(|s| s.split_once(":** "))
            else {
                break;
            };
            let value = value.trim();
            match key {
                "Number" if value == name => {}
                "Category" => category = doc.inline(value),
                "Status" => {
                    let state = if value.starts_with("Draft") {
                        "draft"
                    } else {
                        "published"
                    };
                    status = format!(
                        "<span class=\"status {state}\">{}</span>",
                        doc.inline(value)
                    );
                }
                _ => write!(
                    fields,
                    "<dt>{}</dt><dd>{}</dd>",
                    escape(key),
                    doc.inline(value)
                )
                .unwrap(),
            }
            body = rest;
        }
    }
    if !fields.is_empty() {
        fields = format!("<dl class=\"metadata\">{fields}</dl>");
    }
    let title_html = doc.inline(title.strip_prefix(&format!("{name}: ")).unwrap_or(title));
    let label = match (section_key, name) {
        ("forlica", "README") => "Forlica Reference",
        ("forlica", _) => "Forlica Reference",
        ("rpc", "README") => "RPC Reference",
        ("rpc", _) => "RPC Reference",
        ("skill", _) => "Agent Skill",
        (_, "README") => "Standards",
        (_, n) => n,
    };
    let (nav_specs, nav_forlica, nav_rpc, back_href, back_label) = match section_key {
        "forlica" => ("", " is-active", "", "/forlica/", "← Forlica Reference"),
        "rpc" => ("", "", " is-active", "/rpc/", "← RPC Reference"),
        "skill" => ("", "", "", "/", "← Fortitude Home"),
        _ => (" is-active", "", "", "/specs/", "← All standards"),
    };
    let section_nav = build_section_nav(section_key, path);
    let fallback_desc = match section_key {
        "forlica" => format!("Fortitude (FORT) v{version} Forlica smart contract language reference and developer guide."),
        "rpc" => format!("Fortitude (FORT) v{version} JSON-RPC 2.0, REST, and WebSocket API reference."),
        "skill" => format!("Fortitude (FORT) v{version} ecosystem agent skill, MCP directory, testnet faucet guide, and Forlica auditing best practices."),
        _ => format!("Fortitude (FORT) v{version} protocol specification and technical documentation."),
    };
    let description = extract_description(body, &fallback_desc);
    let canonical_path = match path {
        "specs/README.md" => "specs/",
        "forlica/README.md" => "forlica/",
        "rpc/README.md" => "rpc/",
        other => other,
    };
    let article = doc.markdown(body);
    let contents = if doc.contents.is_empty() {
        String::new()
    } else {
        format!("<details open><summary>On this page</summary><nav aria-label=\"On this page\">{}</nav></details>",doc.contents)
    };
    format!(
        include_str!("reader.html"),
        title = escape(&title.replace('`', "").replace('—', "-")),
        title_html = title_html,
        description = escape(&description),
        path = path,
        canonical_path = canonical_path,
        label = label,
        category = category,
        status = status,
        fields = fields,
        section_nav = section_nav,
        contents = contents,
        article = article,
        nav_specs = nav_specs,
        nav_forlica = nav_forlica,
        nav_rpc = nav_rpc,
        back_href = back_href,
        back_label = back_label
    )
}

fn build_section_nav(section_key: &str, current_path: &str) -> String {
    let items: &[(&str, &str)] = match section_key {
        "forlica" => &[
            ("forlica/README.md", "Index & Overview"),
            ("forlica/getting-started.md", "Getting Started"),
            ("forlica/types-and-storage.md", "Types & Storage"),
            ("forlica/functions-and-control-flow.md", "Functions, Events & Errors"),
            ("forlica/contracts-and-composability.md", "Inheritance & Calls"),
            ("forlica/abi-and-crypto.md", "ABI, Context & PQ Crypto"),
            ("forlica/shielded-zk-and-custody.md", "Shielded ZK & Custody"),
            ("forlica/deferred-execution.md", "Deferred Execution (FIP-117)"),
            ("forlica/solidity-and-assembly.md", "Solidity (.sol) & Assembly"),
            ("forlica/foundry-fortitude.md", "Foundry (forge · cast · anvil)"),
            ("forlica/security-and-auditing.md", "Security & Auditing"),
        ],
        "rpc" => &[
            ("rpc/README.md", "Index & Overview"),
            ("rpc/getting-started.md", "Getting Started"),
            ("rpc/chain-and-consensus.md", "Chain & Consensus"),
            ("rpc/blocks-transactions-and-logs.md", "Blocks, Txs & Logs"),
            ("rpc/contracts-and-state.md", "Contracts & Archive State"),
            ("rpc/shielded-and-finality.md", "Shielded & Finality"),
            ("rpc/prover-archive-and-ops.md", "Provers, Archive & Ops"),
        ],
        _ => return String::new(),
    };
    let heading = if section_key == "forlica" {
        "Forlica Guide"
    } else {
        "RPC Guide"
    };
    let mut links = String::new();
    for (p, label) in items {
        let href = if p.ends_with("/README.md") {
            format!("/{section_key}/")
        } else {
            format!("/{p}")
        };
        let cur = if *p == current_path {
            " aria-current=\"page\""
        } else {
            ""
        };
        write!(links, "<a href=\"{href}\"{cur}>{}</a>", escape(label)).unwrap();
    }
    format!(
        "<details open class=\"guide-nav\"><summary>{heading}</summary><nav aria-label=\"{heading}\">{links}</nav></details>"
    )
}

fn extract_description(body: &str, fallback: &str) -> String {
    let options =
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut in_heading = false;
    let mut heading_text = String::new();
    let mut after_abstract = false;
    let mut in_para = false;
    let mut para_text = String::new();
    let mut list_depth = 0usize;
    let mut abstract_para: Option<String> = None;
    let mut first_good_para: Option<String> = None;

    for event in Parser::new_ext(body, options) {
        match event {
            Event::Start(Tag::Heading { .. }) => {
                in_heading = true;
                heading_text.clear();
                after_abstract = false;
            }
            Event::End(TagEnd::Heading(_)) => {
                in_heading = false;
                if heading_text.trim().eq_ignore_ascii_case("abstract") {
                    after_abstract = true;
                }
            }
            Event::Start(Tag::List(_)) => list_depth += 1,
            Event::End(TagEnd::List(_)) => list_depth = list_depth.saturating_sub(1),
            Event::Start(Tag::Paragraph) => {
                in_para = true;
                para_text.clear();
            }
            Event::End(TagEnd::Paragraph) => {
                in_para = false;
                let clean = para_text.split_whitespace().collect::<Vec<_>>().join(" ");
                if !clean.is_empty() && list_depth == 0 {
                    if after_abstract && abstract_para.is_none() {
                        abstract_para = Some(clean);
                    } else if first_good_para.is_none()
                        && clean.len() >= 30
                        && !clean.starts_with("Companion to:")
                    {
                        first_good_para = Some(clean);
                    }
                }
            }
            Event::Text(t) | Event::Code(t) => {
                if in_heading {
                    heading_text.push_str(&t);
                } else if in_para {
                    para_text.push_str(&t);
                }
            }
            Event::SoftBreak | Event::HardBreak => {
                if in_para {
                    para_text.push(' ');
                }
            }
            _ => {}
        }
        if abstract_para.is_some() {
            break;
        }
    }

    let chosen = abstract_para.or(first_good_para).unwrap_or_else(|| fallback.to_string());
    truncate_summary(&chosen, 195)
}

/// Repairs known `latex2mathml` 0.2.x malformed output:
/// - truncated closing tag `</mro>` -> `</mo>`
/// - unescaped `<` / `>` inside `<mo>` and `<mtext>` elements
/// - unescaped bare `&` (e.g. from `\And` / `\&` -> `<mi>&</mi>`) and non-XML `&lang;` / `&rang;`
fn repair_mathml(mml: &str) -> String {
    let fixed = mml
        .replace("</mro>", "</mo>")
        .replace("&lang;", "&#x27E8;")
        .replace("&rang;", "&#x27E9;");
    let mut pass1 = String::with_capacity(fixed.len() + 16);
    let mut rest = fixed.as_str();
    while let Some(idx) = rest.find("<mo") {
        let after_mo = &rest[idx + 3..];
        let next_ch = after_mo.as_bytes().first().copied();
        if !matches!(next_ch, Some(b'>') | Some(b' ') | Some(b'\t') | Some(b'\n')) {
            pass1.push_str(&rest[..idx + 3]);
            rest = after_mo;
            continue;
        }
        pass1.push_str(&rest[..idx]);
        let Some(open_end) = rest[idx..].find('>') else {
            pass1.push_str(&rest[idx..]);
            rest = "";
            break;
        };
        let open_end = idx + open_end + 1;
        pass1.push_str(&rest[idx..open_end]);
        rest = &rest[open_end..];
        let Some(close_idx) = rest.find("</mo>") else {
            pass1.push_str(rest);
            rest = "";
            break;
        };
        let inner = &rest[..close_idx];
        for ch in inner.chars() {
            match ch {
                '<' => pass1.push_str("&lt;"),
                '>' => pass1.push_str("&gt;"),
                _ => pass1.push(ch),
            }
        }
        pass1.push_str("</mo>");
        rest = &rest[close_idx + 5..];
    }
    pass1.push_str(rest);

    // Escape any bare `&` that is not part of a valid XML 1.0 entity reference
    let mut out = String::with_capacity(pass1.len() + 8);
    let bytes = pass1.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            let tail = &pass1[i + 1..];
            let valid_xml_entity = tail.starts_with("amp;")
                || tail.starts_with("lt;")
                || tail.starts_with("gt;")
                || tail.starts_with("quot;")
                || tail.starts_with("apos;")
                || is_valid_numeric_entity(tail);
            if valid_xml_entity {
                out.push('&');
            } else {
                out.push_str("&amp;");
            }
            i += 1;
        } else {
            let ch = pass1[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

fn is_valid_numeric_entity(after_amp: &str) -> bool {
    let Some(rest) = after_amp.strip_prefix('#') else {
        return false;
    };
    if let Some(hex) = rest.strip_prefix('x').or_else(|| rest.strip_prefix('X')) {
        let Some((digits, _)) = hex.split_once(';') else {
            return false;
        };
        !digits.is_empty() && digits.len() <= 6 && digits.bytes().all(|b| b.is_ascii_hexdigit())
    } else {
        let Some((digits, _)) = rest.split_once(';') else {
            return false;
        };
        !digits.is_empty() && digits.len() <= 7 && digits.bytes().all(|b| b.is_ascii_digit())
    }
}

const MAX_LATEX_BYTES: usize = 1024;

/// Pre-validates LaTeX spans before invoking `latex2mathml 0.2.3` (`DOCS-001` / `DOCS-003`):
/// - length cap (<= 1,024 bytes)
/// - nesting depth cap (<= 32 levels across `{...}`, `\left...\right`, `\begin...\end`)
/// - total recursive operator/macro cap (<= 32 across `^`, `_`, `\sqrt`, `\frac`, `\binom`,
///   `\overset`, `\underset`, accents, style macros, `\begin`, `\middle`, etc.)
/// - bounded token count inside `\begin{...}` environments (<= 128 tokens) & matrix separator cap
///   (<= 48 `&` or `\\`) to prevent O(N^2) matrix string reallocation even with zero separators
/// - exact-boundary `\middle` delimiter allow-list (excluding `\vert`/`\Vert`, prefix collisions
///   like `\middle\langlefoo`, and trailing primes like `\middle\|'`) so `latex2mathml` never hits
///   `unimplemented!()`
fn is_safe_latex(latex: &str) -> bool {
    const MAX_NESTING_DEPTH: usize = 32;
    const MAX_RECURSIVE_OPS: usize = 32;
    const MAX_MATRIX_SEPS: usize = 48;
    const MAX_ENV_TOKENS: usize = 128;

    if latex.len() > MAX_LATEX_BYTES {
        return false;
    }
    let bytes = latex.as_bytes();
    let mut i = 0usize;
    let mut brace_depth = 0usize;
    let mut left_depth = 0usize;
    let mut env_depth = 0usize;
    let mut recursive_ops = 0usize;
    let mut matrix_seps = 0usize;
    let mut env_tokens = 0usize;

    while i < bytes.len() {
        if bytes[i].is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if env_depth > 0 {
            env_tokens += 1;
            if env_tokens > MAX_ENV_TOKENS {
                return false;
            }
        }
        match bytes[i] {
            b'{' => {
                brace_depth += 1;
                if brace_depth + left_depth + env_depth > MAX_NESTING_DEPTH {
                    return false;
                }
                i += 1;
            }
            b'}' => {
                brace_depth = brace_depth.saturating_sub(1);
                i += 1;
            }
            b'^' | b'_' => {
                recursive_ops += 1;
                if recursive_ops > MAX_RECURSIVE_OPS
                    || brace_depth + left_depth + env_depth + recursive_ops > MAX_NESTING_DEPTH * 2
                {
                    return false;
                }
                i += 1;
            }
            b'&' => {
                matrix_seps += 1;
                if matrix_seps > MAX_MATRIX_SEPS {
                    return false;
                }
                i += 1;
            }
            b'\\' => {
                i += 1;
                if i >= bytes.len() {
                    break;
                }
                if bytes[i] == b'\\' {
                    matrix_seps += 1;
                    if matrix_seps > MAX_MATRIX_SEPS {
                        return false;
                    }
                    i += 1;
                    continue;
                }
                if bytes[i].is_ascii_alphabetic() {
                    let cmd_start = i;
                    while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
                        i += 1;
                    }
                    let cmd = &latex[cmd_start..i];
                    match cmd {
                        "left" => {
                            left_depth += 1;
                            if brace_depth + left_depth + env_depth > MAX_NESTING_DEPTH {
                                return false;
                            }
                        }
                        "right" => {
                            left_depth = left_depth.saturating_sub(1);
                        }
                        "begin" => {
                            env_depth += 1;
                            recursive_ops += 1;
                            if brace_depth + left_depth + env_depth > MAX_NESTING_DEPTH
                                || recursive_ops > MAX_RECURSIVE_OPS
                            {
                                return false;
                            }
                        }
                        "end" => {
                            env_depth = env_depth.saturating_sub(1);
                        }
                        "sqrt" | "frac" | "binom" | "tbinom" | "dbinom" | "overset"
                        | "underset" | "overbrace" | "underbrace" | "overparen" | "underparen"
                        | "overbracket" | "underbracket" | "slashed" | "dot" | "ddot" | "bar"
                        | "hat" | "check" | "breve" | "acute" | "grave" | "tilde" | "vec"
                        | "overline" | "underline" | "widehat" | "widetilde"
                        | "overrightarrow" | "overleftarrow" | "mathrm" | "textit" | "mathit"
                        | "textbf" | "mathbf" | "bm" | "symbf" | "mathbb" | "mathfrak"
                        | "mathscr" | "mathsf" | "texttt" | "boldsymbol" => {
                            recursive_ops += 1;
                            if recursive_ops > MAX_RECURSIVE_OPS {
                                return false;
                            }
                        }
                        "middle" => {
                            recursive_ops += 1;
                            if recursive_ops > MAX_RECURSIVE_OPS {
                                return false;
                            }
                            let mut j = i;
                            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                                j += 1;
                            }
                            if j >= bytes.len() {
                                return false;
                            }
                            let after_delim = if matches!(
                                bytes[j],
                                b'|' | b'/' | b'(' | b')' | b'[' | b']'
                            ) {
                                j + 1
                            } else if bytes[j] == b'\\' {
                                let next = j + 1;
                                if next >= bytes.len() {
                                    return false;
                                }
                                if matches!(bytes[next], b'|' | b'{' | b'}') {
                                    next + 1
                                } else if bytes[next].is_ascii_alphabetic() {
                                    let d_start = next;
                                    let mut d_end = next;
                                    while d_end < bytes.len() && bytes[d_end].is_ascii_alphabetic()
                                    {
                                        d_end += 1;
                                    }
                                    let delim_cmd = &latex[d_start..d_end];
                                    if matches!(delim_cmd, "langle" | "rangle") {
                                        d_end
                                    } else {
                                        return false;
                                    }
                                } else {
                                    return false;
                                }
                            } else {
                                return false;
                            };
                            let mut k = after_delim;
                            while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                                k += 1;
                            }
                            if matches!(bytes.get(k), Some(b'\'')) {
                                return false;
                            }
                        }
                        _ => {}
                    }
                } else {
                    // Escaped single symbol like `\&`, `\{`, `\,`, etc.
                    i += 1;
                }
            }
            _ => {
                let ch = latex[i..].chars().next().unwrap();
                i += ch.len_utf8();
            }
        }
    }
    true
}

pub(crate) fn render_mathml(raw_latex: &str, display: bool) -> String {
    // Cap raw expression length upfront before performing sentinel normalization.
    if raw_latex.len() > MAX_LATEX_BYTES {
        return format!("<code>{}</code>", escape(raw_latex));
    }
    // Normalize common LaTeX numeric/text escapes (`{,}`, `\,`, `\_`) so `latex2mathml` renders
    // crisp native MathML across all FIP/FRC specifications with zero client-side JavaScript.
    // `latex2mathml` treats `_` as a subscript operator even inside `\text{...}`, so protect
    // escaped underscores `\_` across parsing and restore literal `_` in the emitted MathML.
    const UNDERSCORE_SENTINEL: &str = "ZZFORTUNDERSCOREZZ";
    let normalized = raw_latex
        .replace("{,}", ",")
        .replace("\\,", " ")
        .replace("\\_", UNDERSCORE_SENTINEL);
    if !is_safe_latex(&normalized) {
        return format!("<code>{}</code>", escape(raw_latex));
    }
    let style = if display {
        latex2mathml::DisplayStyle::Block
    } else {
        latex2mathml::DisplayStyle::Inline
    };
    match latex2mathml::latex_to_mathml(&normalized, style) {
        Ok(mml) if !mml.contains("[PARSE ERROR") => {
            let restored = repair_mathml(&mml.replace(UNDERSCORE_SENTINEL, "_"));
            if display {
                format!("<span class=\"math-display\">{restored}</span>")
            } else {
                format!("<span class=\"math-inline\">{restored}</span>")
            }
        }
        _ => format!("<code>{}</code>", escape(raw_latex)),
    }
}

pub(crate) fn truncate_summary(s: &str, max_chars: usize) -> String {
    let trimmed = s.trim();
    if trimmed.chars().count() <= max_chars {
        if let Some(stripped) = trimmed.strip_suffix(':') {
            return format!("{stripped}.");
        }
        return trimmed.to_string();
    }
    let mut end = 0usize;
    let mut last_space = 0usize;
    for (count, (idx, ch)) in trimmed.char_indices().enumerate() {
        if count >= max_chars {
            break;
        }
        end = idx + ch.len_utf8();
        if ch == ' ' {
            last_space = idx;
        }
    }
    let cut = if last_space > end / 2 { last_space } else { end };
    let head = trimmed[..cut].trim_end_matches(|c: char| {
        matches!(c, ' ' | ',' | ';' | ':' | '-' | '—' | '–' | '(')
    });
    format!("{head}…")
}

/// Zero-dependency build-time syntax highlighter producing compact `<span class="tok-*">` markup
/// (100% strict-CSP safe, zero runtime JS overhead, preserves plain `code.textContent` for Copy).
pub(crate) fn highlight_code(lang: &str, code: &str) -> String {
    let lang_l = lang.to_ascii_lowercase();
    match lang_l.as_str() {
        "forlica" | "for" | "solidity" | "sol" => highlight_clike(code, LangKind::Forlica),
        "ts" | "typescript" | "js" | "javascript" => highlight_clike(code, LangKind::TypeScript),
        "rust" | "rs" | "wit" => highlight_clike(code, LangKind::RustWit),
        "json" | "jsonc" => highlight_json(code),
        "bash" | "sh" | "shell" | "zsh" => highlight_shell(code),
        "toml" | "yaml" | "yml" | "ini" | "env" => highlight_config(code),
        _ => escape(code),
    }
}

#[derive(Copy, Clone, PartialEq, Eq)]
enum LangKind {
    Forlica,
    TypeScript,
    RustWit,
}

fn push_tok(out: &mut String, cls: &str, text: &str) {
    out.push_str("<span class=\"tok-");
    out.push_str(cls);
    out.push_str("\">");
    out.push_str(&escape(text));
    out.push_str("</span>");
}

fn is_ident_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_'
}

fn is_ident_cont(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn is_forlica_type(w: &str) -> bool {
    if matches!(
        w,
        "bool" | "uint" | "int" | "string" | "bytes" | "tag32" | "address" | "merkle20" | "zkProof"
    ) {
        return true;
    }
    if let Some(n) = w.strip_prefix("uint").or_else(|| w.strip_prefix("int")) {
        return n.parse::<u16>().ok().is_some_and(|v| v >= 8 && v <= 256 && v % 8 == 0);
    }
    if let Some(n) = w.strip_prefix("bytes") {
        return n.parse::<u16>().ok().is_some_and(|v| (1..=32).contains(&v));
    }
    false
}

fn classify_ident(w: &str, kind: LangKind) -> Option<&'static str> {
    match kind {
        LangKind::Forlica => {
            if matches!(
                w,
                "contract" | "abstract" | "interface" | "library" | "function" | "constructor"
                    | "modifier" | "event" | "error" | "struct" | "enum" | "mapping" | "shielded"
                    | "circuit" | "external" | "public" | "internal" | "private" | "view" | "pure"
                    | "payable" | "virtual" | "override" | "returns" | "return" | "if" | "else"
                    | "for" | "while" | "do" | "break" | "continue" | "try" | "catch" | "unchecked"
                    | "using" | "import" | "from" | "is" | "memory" | "storage" | "calldata"
                    | "constant" | "immutable" | "indexed" | "emit" | "revert" | "require"
                    | "assert" | "delete" | "type" | "super" | "this" | "new" | "pragma"
                    | "fallback" | "receive"
            ) {
                Some("kw")
            } else if matches!(w, "true" | "false") {
                Some("num")
            } else if is_forlica_type(w) {
                Some("ty")
            } else if matches!(
                w,
                "msg" | "block" | "abi" | "crypto" | "custody" | "zk" | "sha3" | "gasleft"
                    | "sload" | "sstore" | "delegatecall" | "cloneContract" | "initCloned"
                    | "merkleRoot"
            ) {
                Some("builtin")
            } else if w.as_bytes().first().is_some_and(|b| b.is_ascii_uppercase()) {
                Some("ty")
            } else {
                None
            }
        }
        LangKind::TypeScript => {
            if matches!(
                w,
                "import" | "export" | "from" | "const" | "let" | "var" | "function" | "async"
                    | "await" | "return" | "if" | "else" | "for" | "of" | "in" | "while" | "try"
                    | "catch" | "throw" | "new" | "class" | "interface" | "type" | "extends"
                    | "implements" | "as" | "typeof" | "readonly" | "break" | "continue"
            ) {
                Some("kw")
            } else if matches!(w, "true" | "false" | "null" | "undefined") {
                Some("num")
            } else if matches!(w, "console" | "process" | "Buffer" | "Promise" | "BigInt" | "Math") {
                Some("builtin")
            } else if w.as_bytes().first().is_some_and(|b| b.is_ascii_uppercase()) {
                Some("ty")
            } else {
                None
            }
        }
        LangKind::RustWit => {
            if matches!(
                w,
                "pub" | "fn" | "let" | "mut" | "const" | "static" | "struct" | "enum" | "trait"
                    | "impl" | "for" | "in" | "if" | "else" | "match" | "while" | "loop" | "break"
                    | "continue" | "return" | "use" | "mod" | "async" | "await" | "where" | "as"
                    | "type" | "ref" | "move" | "unsafe" | "extern" | "package" | "world"
                    | "interface" | "record" | "variant" | "resource" | "export" | "import"
                    | "func" | "result" | "option" | "list" | "tuple"
            ) {
                Some("kw")
            } else if matches!(w, "true" | "false") {
                Some("num")
            } else if matches!(
                w,
                "u8" | "u16" | "u32" | "u64" | "u128" | "usize" | "i8" | "i16" | "i32" | "i64"
                    | "i128" | "isize" | "bool" | "char" | "str" | "String" | "Vec" | "Option"
                    | "Result" | "Arc" | "Self" | "self"
            ) || w.as_bytes().first().is_some_and(|b| b.is_ascii_uppercase())
            {
                Some("ty")
            } else {
                None
            }
        }
    }
}

fn highlight_clike(code: &str, kind: LangKind) -> String {
    let b = code.as_bytes();
    let n = b.len();
    let mut i = 0;
    let mut out = String::with_capacity(n * 2);
    while i < n {
        // Line comment //
        if b[i] == b'/' && i + 1 < n && b[i + 1] == b'/' {
            let start = i;
            while i < n && b[i] != b'\n' {
                i += 1;
            }
            push_tok(&mut out, "com", &code[start..i]);
            continue;
        }
        // Block comment /* ... */
        if b[i] == b'/' && i + 1 < n && b[i + 1] == b'*' {
            let start = i;
            i += 2;
            while i + 1 < n && !(b[i] == b'*' && b[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(n);
            push_tok(&mut out, "com", &code[start..i]);
            continue;
        }
        // Forlica hex"..." literal
        if kind == LangKind::Forlica
            && code[i..].starts_with("hex\"")
        {
            let start = i;
            i += 4;
            while i < n && b[i] != b'"' {
                i += 1;
            }
            if i < n {
                i += 1;
            }
            push_tok(&mut out, "str", &code[start..i]);
            continue;
        }
        // Quoted strings ("...", '...', `...`)
        if b[i] == b'"'
            || (b[i] == b'\'' && kind != LangKind::RustWit)
            || (b[i] == b'`' && kind == LangKind::TypeScript)
        {
            let q = b[i];
            let start = i;
            i += 1;
            while i < n {
                if b[i] == b'\\' && i + 1 < n {
                    i += 2;
                    continue;
                }
                if b[i] == q {
                    i += 1;
                    break;
                }
                i += 1;
            }
            push_tok(&mut out, "str", &code[start..i]);
            continue;
        }
        // Numbers (hex or decimal, with _ separators and JS BigInt `n`)
        if b[i].is_ascii_digit() {
            let start = i;
            if b[i] == b'0' && i + 1 < n && (b[i + 1] == b'x' || b[i + 1] == b'X') {
                i += 2;
                while i < n && (b[i].is_ascii_hexdigit() || b[i] == b'_') {
                    i += 1;
                }
            } else {
                while i < n && (b[i].is_ascii_digit() || b[i] == b'_') {
                    i += 1;
                }
            }
            if kind == LangKind::TypeScript && i < n && b[i] == b'n' {
                i += 1;
            }
            push_tok(&mut out, "num", &code[start..i]);
            continue;
        }
        // Identifiers & function calls
        if is_ident_start(b[i]) {
            let start = i;
            while i < n && is_ident_cont(b[i]) {
                i += 1;
            }
            let word = &code[start..i];
            if let Some(cls) = classify_ident(word, kind) {
                push_tok(&mut out, cls, word);
            } else if i < n && (b[i] == b'(' || (kind == LangKind::RustWit && b[i] == b'!')) {
                push_tok(&mut out, "fn", word);
            } else {
                out.push_str(&escape(word));
            }
            continue;
        }
        // Advance one UTF-8 char
        let ch = code[i..].chars().next().unwrap();
        let end = i + ch.len_utf8();
        out.push_str(&escape(&code[i..end]));
        i = end;
    }
    out
}

fn highlight_json(code: &str) -> String {
    let b = code.as_bytes();
    let n = b.len();
    let mut i = 0;
    let mut out = String::with_capacity(n * 2);
    while i < n {
        if b[i] == b'"' {
            let start = i;
            i += 1;
            while i < n {
                if b[i] == b'\\' && i + 1 < n {
                    i += 2;
                    continue;
                }
                if b[i] == b'"' {
                    i += 1;
                    break;
                }
                i += 1;
            }
            let mut j = i;
            while j < n && b[j].is_ascii_whitespace() {
                j += 1;
            }
            let cls = if j < n && b[j] == b':' { "key" } else { "str" };
            push_tok(&mut out, cls, &code[start..i]);
            continue;
        }
        if b[i].is_ascii_digit() || (b[i] == b'-' && i + 1 < n && b[i + 1].is_ascii_digit()) {
            let start = i;
            i += 1;
            while i < n && (b[i].is_ascii_digit() || matches!(b[i], b'.' | b'e' | b'E' | b'+' | b'-')) {
                i += 1;
            }
            push_tok(&mut out, "num", &code[start..i]);
            continue;
        }
        if is_ident_start(b[i]) {
            let start = i;
            while i < n && is_ident_cont(b[i]) {
                i += 1;
            }
            let w = &code[start..i];
            if matches!(w, "true" | "false" | "null") {
                push_tok(&mut out, "kw", w);
            } else {
                out.push_str(&escape(w));
            }
            continue;
        }
        let ch = code[i..].chars().next().unwrap();
        let end = i + ch.len_utf8();
        out.push_str(&escape(&code[i..end]));
        i = end;
    }
    out
}

fn highlight_shell(code: &str) -> String {
    let mut out = String::with_capacity(code.len() * 2);
    for (li, line) in code.split('\n').enumerate() {
        if li > 0 {
            out.push('\n');
        }
        let trimmed = line.trim_start();
        if trimmed.starts_with('#') {
            push_tok(&mut out, "com", line);
            continue;
        }
        let b = line.as_bytes();
        let n = b.len();
        let mut i = 0;
        let mut expect_cmd = true;
        while i < n {
            if b[i] == b'#' && (i == 0 || b[i - 1].is_ascii_whitespace()) {
                push_tok(&mut out, "com", &line[i..]);
                break;
            }
            if b[i] == b'\'' || b[i] == b'"' {
                let q = b[i];
                let start = i;
                i += 1;
                while i < n {
                    if q == b'"' && b[i] == b'\\' && i + 1 < n {
                        i += 2;
                        continue;
                    }
                    if b[i] == q {
                        i += 1;
                        break;
                    }
                    i += 1;
                }
                push_tok(&mut out, "str", &line[start..i]);
                expect_cmd = false;
                continue;
            }
            if b[i] == b'$' {
                let start = i;
                i += 1;
                if i < n && b[i] == b'{' {
                    while i < n && b[i] != b'}' {
                        i += 1;
                    }
                    if i < n {
                        i += 1;
                    }
                } else {
                    while i < n && is_ident_cont(b[i]) {
                        i += 1;
                    }
                }
                push_tok(&mut out, "builtin", &line[start..i]);
                expect_cmd = false;
                continue;
            }
            if b[i] == b'-' && (i == 0 || b[i - 1].is_ascii_whitespace()) {
                let start = i;
                while i < n && !b[i].is_ascii_whitespace() && b[i] != b'=' {
                    i += 1;
                }
                push_tok(&mut out, "key", &line[start..i]);
                expect_cmd = false;
                continue;
            }
            if matches!(b[i], b'|' | b'&' | b';') {
                let start = i;
                i += 1;
                if i < n && b[i] == b[start] {
                    i += 1;
                }
                push_tok(&mut out, "kw", &line[start..i]);
                expect_cmd = true;
                continue;
            }
            if !b[i].is_ascii_whitespace() {
                let start = i;
                while i < n && !b[i].is_ascii_whitespace() && !matches!(b[i], b'|' | b'&' | b';' | b'"' | b'\'') {
                    i += 1;
                }
                let word = &line[start..i];
                if expect_cmd {
                    if matches!(word, "for" | "in" | "do" | "done" | "if" | "then" | "fi" | "export" | "set") {
                        push_tok(&mut out, "kw", word);
                    } else if word.contains('=') && !word.starts_with("http") {
                        let (k, v) = word.split_once('=').unwrap();
                        push_tok(&mut out, "key", k);
                        out.push('=');
                        push_tok(&mut out, "str", v);
                    } else {
                        push_tok(&mut out, "fn", word);
                        expect_cmd = false;
                    }
                } else if word.starts_with("https://") || word.starts_with("http://") || word.starts_with("wss://") {
                    push_tok(&mut out, "ty", word);
                } else {
                    out.push_str(&escape(word));
                }
                continue;
            }
            let ch = line[i..].chars().next().unwrap();
            let end = i + ch.len_utf8();
            out.push_str(&escape(&line[i..end]));
            i = end;
        }
    }
    out
}

fn highlight_config(code: &str) -> String {
    let mut out = String::with_capacity(code.len() * 2);
    for (li, line) in code.split('\n').enumerate() {
        if li > 0 {
            out.push('\n');
        }
        let trimmed = line.trim_start();
        if trimmed.starts_with('#') {
            push_tok(&mut out, "com", line);
        } else if trimmed.starts_with('[') && trimmed.ends_with(']') {
            push_tok(&mut out, "kw", line);
        } else if let Some((k, v)) = line.split_once('=') {
            push_tok(&mut out, "key", k);
            out.push('=');
            let vt = v.trim();
            if vt.starts_with('"') || vt.starts_with('\'') {
                push_tok(&mut out, "str", v);
            } else if matches!(vt, "true" | "false") || vt.chars().all(|c| c.is_ascii_digit() || c == '_') {
                push_tok(&mut out, "num", v);
            } else {
                out.push_str(&escape(v));
            }
        } else {
            out.push_str(&escape(line));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mailto_links_strictly_validated() {
        assert_eq!(href("mailto:hello@grexie.com", "/specs/"), "mailto:hello@grexie.com");
        assert_eq!(href("mailto:security@grexie.com", "/"), "mailto:security@grexie.com");
        assert_eq!(href("mailto:bad?subject=x@grexie.com", "/"), "#");
        assert_eq!(href("mailto:a@b.com?body=evil", "/"), "#");
        assert_eq!(href("javascript:alert(1)", "/"), "#");
        assert_eq!(href("data:text/html,<script>", "/"), "#");
        assert_eq!(href("https://fortitude.grexie.com/specs/", "/"), "https://fortitude.grexie.com/specs/");
    }

    #[test]
    fn mathml_escapes_inequalities_and_fixes_mro() {
        let rendered = render_mathml("a < b", false);
        assert!(rendered.contains("&lt;"), "expected &lt; in {rendered}");
        assert!(!rendered.contains("<mo><</mo>"), "raw < inside <mo> in {rendered}");
        assert!(!rendered.contains("</mro>"), "truncated </mro> in {rendered}");

        let gt = render_mathml("x > y", false);
        assert!(gt.contains("&gt;"), "expected &gt; in {gt}");
        assert!(!gt.contains("<mo>></mo>"), "raw > inside <mo> in {gt}");

        let repaired = repair_mathml("<math><mrow><mo><</mo><mo stretchy=\"false\">></mro></mrow></math>");
        assert_eq!(
            repaired,
            "<math><mrow><mo>&lt;</mo><mo stretchy=\"false\">&gt;</mo></mrow></math>"
        );

        let big = render_mathml(r"\big( a + b \big)", false);
        assert!(!big.contains("</mro>"), "truncated </mro> in {big}");
        assert!(!big.contains("&lt;/mrow&gt;"), "corrupted escaped </mrow> in {big}");
        let open_mo = big.matches("<mo").count();
        let close_mo = big.matches("</mo>").count();
        assert_eq!(open_mo, close_mo, "unbalanced <mo> in {big}");
        let open_mrow = big.matches("<mrow").count();
        let close_mrow = big.matches("</mrow>").count();
        assert_eq!(open_mrow, close_mrow, "unbalanced <mrow> in {big}");
    }

    #[test]
    fn href_rejects_parent_protocol_relative_and_backslash_bypass() {
        assert_eq!(href("..//evil.com", "/forlica/"), "#");
        assert_eq!(href("../..//evil.com", "/forlica/"), "#");
        assert_eq!(href("../\\evil.com", "/forlica/"), "#");
        assert_eq!(href("../../https://evil.com", "/forlica/"), "#");
        assert_eq!(href("../specs/FIP-100.md", "/forlica/"), "/specs/FIP-100.md");
        assert_eq!(href("./types-and-storage.md", "/forlica/"), "/forlica/types-and-storage.md");
    }

    #[test]
    fn mathml_hardening_prevents_panics_oom_and_unescaped_ampersand() {
        let mid_bad = render_mathml(r"\left( a \middle x b \right)", false);
        assert!(mid_bad.starts_with("<code>"), "disallowed \\middle must fall back safely: {mid_bad}");

        let mid_ok = render_mathml(r"\left( a \middle| b \right)", false);
        assert!(mid_ok.contains("<math"), "safe \\middle| must still render: {mid_ok}");

        let deep = format!("{}x{}", "{".repeat(500), "}".repeat(500));
        let deep_out = render_mathml(&deep, false);
        assert!(deep_out.starts_with("<code>"), "500-deep braces must fall back safely");

        let mat = format!(r"\begin{{matrix}}{}\end{{matrix}}", "a & ".repeat(500));
        let mat_out = render_mathml(&mat, true);
        assert!(mat_out.starts_with("<code>"), "500-cell matrix must fall back safely");

        let amp_out = render_mathml(r"\And \&", false);
        assert!(!amp_out.contains("<mi>&</mi>"), "bare & leaked: {amp_out}");
        assert!(amp_out.contains("&amp;"), "expected &amp; entity: {amp_out}");

        let langle_out = render_mathml(r"\langle x \rangle", false);
        assert!(!langle_out.contains("&lang;") && !langle_out.contains("&rang;"), "XML-invalid named entity leaked: {langle_out}");
    }

    #[test]
    fn docs001_latex2mathml_panic_traps_recursion_and_matrix_dos_are_blocked() {
        let start = std::time::Instant::now();

        // 1. Disallowed \middle delimiters, prefix collisions, and trailing primes
        for bad_middle in [
            r"\left( a \middle\vert b \right)",
            r"\left( a \middle\Vert b \right)",
            r"\left( a \middle\langlefoo b \right)",
            r"\left( a \middle\ranglebar b \right)",
            r"\left( a \middle\|' b \right)",
            r"\left( a \middle\| ' b \right)",
            r"\left( a \middle|' b \right)",
            r"\left( a \middle\langle' b \right)",
        ] {
            let out = render_mathml(bad_middle, false);
            assert!(
                out.starts_with("<code>"),
                "unsafe \\middle input must fall back to <code> without panicking: {bad_middle} -> {out}"
            );
        }

        // Safe exact-boundary \middle delimiters still render native MathML
        for ok_middle in [
            r"\left( a \middle| b \right)",
            r"\left( a \middle\| b \right)",
            r"\left( a \middle\langle b \right)",
        ] {
            let out = render_mathml(ok_middle, false);
            assert!(
                out.contains("<math"),
                "safe \\middle input must still render MathML: {ok_middle} -> {out}"
            );
        }

        // 2. Unbounded operator/macro recursion (both >1024 B and <1024 B inputs)
        let sqrt_500 = format!("{}x", r"\sqrt".repeat(500));
        assert!(render_mathml(&sqrt_500, false).starts_with("<code>"));
        let sqrt_40 = format!("{}x", r"\sqrt".repeat(40));
        assert!(sqrt_40.len() < 1024);
        assert!(render_mathml(&sqrt_40, false).starts_with("<code>"));
        let frac_40 = format!("{}a", r"\frac".repeat(40));
        assert!(render_mathml(&frac_40, false).starts_with("<code>"));
        let caret_40 = format!("x{}", "^x".repeat(40));
        assert!(render_mathml(&caret_40, false).starts_with("<code>"));
        let sub_40 = format!("x{}", "_x".repeat(40));
        assert!(render_mathml(&sub_40, false).starts_with("<code>"));

        // 3. O(N^2) matrix DoS with zero `&` / `\\` separators (both 4000 tokens and <1024B 200 tokens)
        let mat_4000 = format!(r"\begin{{matrix}}{}\end{{matrix}}", "a ".repeat(4000));
        assert!(render_mathml(&mat_4000, true).starts_with("<code>"));
        let mat_200 = format!(r"\begin{{matrix}}{}\end{{matrix}}", "a ".repeat(200));
        assert!(mat_200.len() < 1024);
        assert!(render_mathml(&mat_200, true).starts_with("<code>"));

        // Legitimate small matrix still renders cleanly
        let mat_ok = r"\begin{matrix} a & b \\ c & d \end{matrix}";
        assert!(render_mathml(mat_ok, true).contains("<mtable"));

        assert!(
            start.elapsed() < std::time::Duration::from_secs(2),
            "DOCS-001 tests took too long: {:?}",
            start.elapsed()
        );
    }

    #[test]
    fn contact_helper_and_hello_email_render_support_button() {
        let files: Vec<String> = Vec::new();
        let mut doc = Document {
            files: &files,
            section_root: "/specs/",
            anchors: HashSet::new(),
            contents: String::new(),
        };
        let md = "Need help? [contact] or [Talk to us][contact] or [Ask](contact). Email hello@grexie.com or [Email](mailto:hello@grexie.com). Code `[contact]` and `hello@grexie.com` stay literal.";
        let out = doc.markdown(md);
        assert!(out.contains(r#"data-grexie-support-action="new-chat""#), "missing support button: {out}");
        assert!(out.contains(">Contact us</button>"), "missing default label: {out}");
        assert!(out.contains(">Talk to us</button>"), "missing custom reference label: {out}");
        assert!(out.contains(">Ask</button>"), "missing custom inline label: {out}");
        assert!(out.contains(">Email</button>"), "missing mailto custom label: {out}");
        assert!(!out.contains("mailto:hello@grexie.com"), "mailto:hello@grexie.com must be replaced: {out}");
        assert!(out.contains("<code>[contact]</code>"), "inline code [contact] must stay literal: {out}");
        assert!(out.contains("<code>hello@grexie.com</code>"), "inline code email must stay literal: {out}");
    }
}
