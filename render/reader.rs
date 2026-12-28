//! Compile the standards into self-contained HTML. No Markdown parser ships in Wasm.
use pulldown_cmark::{html, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::collections::HashSet;
use std::fmt::Write;

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

// Only published links, local references and HTTPS URLs. Render source HTML literally.
fn href(url: &str, section_root: &str) -> String {
    if url
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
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
    if let Some(rest) = url.strip_prefix("../") {
        return format!("/{rest}");
    }
    format!("{section_root}{}", url.trim_start_matches("./"))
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
        let mut heading = None;
        let mut label = String::new();
        for event in Parser::new_ext(input, options) {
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
    let (title, body) = source.split_once('\n').expect("document title");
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
        (_, "README") => "Standards",
        (_, n) => n,
    };
    let (nav_specs, nav_forlica, nav_rpc, back_href, back_label) = match section_key {
        "forlica" => ("", " is-active", "", "/forlica/", "← Forlica Reference"),
        "rpc" => ("", "", " is-active", "/rpc/", "← RPC Reference"),
        _ => (" is-active", "", "", "/specs/", "← All standards"),
    };
    let section_nav = build_section_nav(section_key, path);
    let fallback_desc = match section_key {
        "forlica" => format!("Fortitude (FORT) v{version} Forlica smart contract language reference and developer guide."),
        "rpc" => format!("Fortitude (FORT) v{version} JSON-RPC 2.0, REST, and WebSocket API reference."),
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
        title = escape(&title.replace('`', "")),
        title_html = title_html,
        description = escape(&description),
        version = version,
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

fn render_mathml(raw_latex: &str, display: bool) -> String {
    // Normalize common LaTeX numeric/text escapes (`{,}`, `\,`, `\_`) so `latex2mathml` renders
    // crisp native MathML across all FIP/FRC specifications with zero client-side JavaScript.
    // `latex2mathml` treats `_` as a subscript operator even inside `\text{...}`, so protect
    // escaped underscores `\_` across parsing and restore literal `_` in the emitted MathML.
    const UNDERSCORE_SENTINEL: &str = "ZZFORTUNDERSCOREZZ";
    let normalized = raw_latex
        .replace("{,}", ",")
        .replace("\\,", " ")
        .replace("\\_", UNDERSCORE_SENTINEL);
    let style = if display {
        latex2mathml::DisplayStyle::Block
    } else {
        latex2mathml::DisplayStyle::Inline
    };
    match latex2mathml::latex_to_mathml(&normalized, style) {
        Ok(mml) if !mml.contains("[PARSE ERROR") => {
            let restored = mml.replace(UNDERSCORE_SENTINEL, "_");
            if display {
                format!("<span class=\"math-display\">{restored}</span>")
            } else {
                format!("<span class=\"math-inline\">{restored}</span>")
            }
        }
        _ => format!("<code>{}</code>", escape(raw_latex)),
    }
}

fn truncate_summary(s: &str, max_chars: usize) -> String {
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
