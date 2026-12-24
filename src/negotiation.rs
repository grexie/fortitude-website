//! A wildcard-only Accept is common for package consumers. Keep Markdown as
//! the default for CLI/programmatic clients and opt into HTML for browsers
//! (explicit `Accept: text/html`) as well as social link-preview and search
//! crawlers that send `Accept: */*` or omit `Accept` while expecting HTML
//! OpenGraph / Twitter Card metadata.

const LINK_PREVIEW_BOTS: &[&str] = &[
    "twitterbot",
    "facebookexternalhit",
    "facebot",
    "meta-externalagent",
    "meta-externalfetcher",
    "instagram",
    "whatsapp",
    "telegrambot",
    "discordbot",
    "slackbot",
    "linkedinbot",
    "applebot",
    "bluesky",
    "cardyb",
    "mastodon",
    "pleroma",
    "akkoma",
    "misskey",
    "calckey",
    "firefish",
    "lemmy",
    "pixelfed",
    "redditbot",
    "pinterest",
    "signal",
    "skypeuripreview",
    "microsoftpreview",
    "bingpreview",
    "teams",
    "snapchat",
    "viber",
    "line/",
    "kakaotalk",
    "micromessenger",
    "lark",
    "feishu",
    "dingtalk",
    "mattermost",
    "zulip",
    "synapse",
    "embedly",
    "iframely",
    "opengraph",
    "linkpreview",
    "unfurl",
    "vkshare",
    "quora link preview",
    "outbrain",
    "tumblr",
    "flipboard",
    "bitlybot",
    "googlebot",
    "google-inspectiontool",
    "mediapartners-google",
    "adsbot-google",
    "bingbot",
    "duckduckbot",
    "baiduspider",
    "yandexbot",
    "chatgpt-user",
    "oai-searchbot",
    "perplexitybot",
    "claudebot",
    "w3c_validator",
];

fn contains_ascii_ignore_case(haystack: &str, needle_lower: &str) -> bool {
    let h = haystack.as_bytes();
    let n = needle_lower.as_bytes();
    if n.is_empty() {
        return true;
    }
    if n.len() > h.len() {
        return false;
    }
    h.windows(n.len()).any(|w| {
        w.iter()
            .zip(n.iter())
            .all(|(a, b)| a.to_ascii_lowercase() == *b)
    })
}

pub fn is_link_preview_bot(user_agent: &str) -> bool {
    LINK_PREVIEW_BOTS
        .iter()
        .any(|needle| contains_ascii_ignore_case(user_agent, needle))
}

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

#[allow(dead_code)]
pub fn wants_html<'a>(query: &str, headers: impl Iterator<Item = &'a [u8]>) -> bool {
    wants_html_with_ua(query, headers, core::iter::empty())
}

pub fn wants_html_with_ua<'a>(
    query: &str,
    accept_headers: impl Iterator<Item = &'a [u8]>,
    user_agent_headers: impl Iterator<Item = &'a [u8]>,
) -> bool {
    if query
        .split('&')
        .any(|p| matches!(p, "raw" | "raw=1" | "raw=true"))
    {
        return false;
    }
    let (mut html, mut md) = (0u16, 0u16);
    let mut html_rejected = false;
    let mut saw_accept = false;
    let mut allows_html_via_wildcard = false;
    for bytes in accept_headers {
        let Ok(accept) = core::str::from_utf8(bytes) else {
            continue;
        };
        for range in accept.split(',') {
            let mut parts = range.split(';');
            let mime = parts.next().unwrap_or("").trim();
            if mime.is_empty() {
                continue;
            }
            saw_accept = true;
            let q = parts
                .filter_map(|s| s.split_once('='))
                .find(|(key, _)| key.trim().eq_ignore_ascii_case("q"))
                .map_or(1000, |(_, v)| quality(v.trim()));
            if mime.eq_ignore_ascii_case("text/html") {
                if q == 0 {
                    html_rejected = true;
                }
                html = html.max(q);
            } else if mime.eq_ignore_ascii_case("text/markdown")
                || mime.eq_ignore_ascii_case("text/plain")
            {
                md = md.max(q);
            } else if (mime == "*/*" || mime.eq_ignore_ascii_case("text/*")) && q > 0 {
                allows_html_via_wildcard = true;
            }
        }
    }
    if html > 0 && html >= md {
        return true;
    }
    if html == 0 && !html_rejected && md == 0 && (!saw_accept || allows_html_via_wildcard) {
        for bytes in user_agent_headers {
            if let Ok(ua) = core::str::from_utf8(bytes) {
                if is_link_preview_bot(ua) {
                    return true;
                }
            }
        }
    }
    false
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
    #[test]
    fn social_preview_bots_receive_html_unless_raw() {
        for ua in [
            "Twitterbot/1.0",
            "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
            "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
            "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
            "TelegramBot (like TwitterBot)",
            "WhatsApp/2.24.1 N",
            "LinkedInBot/1.0 (compatible; Mozilla/5.0)",
            "Bluesky Cardyb/1.1 (+mailto:support@bsky.app)",
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        ] {
            // Wildcard Accept
            assert!(
                wants_html_with_ua("", [b"*/*".as_slice()].into_iter(), [ua.as_bytes()].into_iter()),
                "wildcard accept for {ua}"
            );
            // Missing Accept
            assert!(
                wants_html_with_ua("", core::iter::empty(), [ua.as_bytes()].into_iter()),
                "empty accept for {ua}"
            );
            // Explicit ?raw=1 still returns Markdown
            assert!(
                !wants_html_with_ua("raw=1", [b"*/*".as_slice()].into_iter(), [ua.as_bytes()].into_iter()),
                "raw=1 for {ua}"
            );
            // Explicit Accept: text/markdown still returns Markdown
            assert!(
                !wants_html_with_ua("", [b"text/markdown".as_slice()].into_iter(), [ua.as_bytes()].into_iter()),
                "text/markdown for {ua}"
            );
            // Explicit text/html;q=0 still returns Markdown
            assert!(
                !wants_html_with_ua("", [b"text/html;q=0,*/*".as_slice()].into_iter(), [ua.as_bytes()].into_iter()),
                "html q=0 for {ua}"
            );
        }
        // Generic CLI/package tools keep raw Markdown
        for ua in ["curl/8.7.1", "node", "Wget/1.21.4", "python-requests/2.32.0", "Go-http-client/2.0"] {
            assert!(
                !wants_html_with_ua("", [b"*/*".as_slice()].into_iter(), [ua.as_bytes()].into_iter()),
                "cli tool {ua} must keep markdown"
            );
        }
    }
}
