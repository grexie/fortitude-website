//! A wildcard-only Accept is common for package consumers. Keep Markdown as
//! the default and opt into HTML only for an explicit, acceptable preference.
fn quality(value: &str) -> u16 {
    let (whole, frac) = value.split_once('.').unwrap_or((value, ""));
    if frac.len() > 3 || !frac.bytes().all(|b| b.is_ascii_digit()) {
        return 0;
    }
    match whole {
        "1" if frac.bytes().all(|b| b == b'0') => 1000,
        "0" => frac
            .bytes()
            .zip([100, 10, 1])
            .map(|(b, place)| (b - b'0') as u16 * place)
            .sum(),
        _ => 0,
    }
}

pub fn wants_html<'a>(query: &str, headers: impl Iterator<Item = &'a [u8]>) -> bool {
    if query
        .split('&')
        .any(|p| matches!(p, "raw" | "raw=1" | "raw=true"))
    {
        return false;
    }
    let (mut html, mut md) = (0, 0);
    for bytes in headers {
        let Ok(accept) = core::str::from_utf8(bytes) else {
            continue;
        };
        for range in accept.split(',') {
            let mut parts = range.split(';');
            let mime = parts.next().unwrap_or("").trim();
            let q = parts
                .filter_map(|s| s.split_once('='))
                .find(|(key, _)| key.trim().eq_ignore_ascii_case("q"))
                .map_or(1000, |(_, v)| quality(v.trim()));
            if mime.eq_ignore_ascii_case("text/html") {
                html = html.max(q);
            } else if mime.eq_ignore_ascii_case("text/markdown")
                || mime.eq_ignore_ascii_case("text/plain")
            {
                md = md.max(q);
            }
        }
    }
    html > 0 && html >= md
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_and_raw() {
        let accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
        for query in ["", "v=1", "other=raw=1"] {
            assert!(wants_html(query, [accept.as_bytes()].into_iter()));
        }
        for query in ["raw", "raw=1", "a=1&raw=true&b=2"] {
            assert!(!wants_html(query, [accept.as_bytes()].into_iter()));
        }
    }
    #[test]
    fn preserve_source_for_tools() {
        assert!(!wants_html("", core::iter::empty()));
        for v in [
            "",
            "*/*",
            "text/*",
            "text/markdown",
            "text/html;q=0,*/*",
            "text/html;q=0.01, text/markdown;q=0.9",
            "text/html;q=2",
            "text/html;q=0.000",
        ] {
            assert!(!wants_html("", [v.as_bytes()].into_iter()), "{v}");
        }
        assert!(wants_html(
            "",
            [
                "text/plain;q=0.5".as_bytes(),
                "Text/HTML ; Q=0.7".as_bytes()
            ]
            .into_iter()
        ));
    }
}
