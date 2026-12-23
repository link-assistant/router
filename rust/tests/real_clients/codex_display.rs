//! Codex 0.180 renders a display name in the footer. Cursor movements can
//! remove spaces between words. The captured request still needs the exact ID.
pub(super) fn ready(text: &str) -> bool {
    if text.contains(super::CODEX.model) {
        return true;
    }
    let compact = text.split_whitespace().collect::<String>();
    compact.contains("AskCodextodoanything") && compact.contains("GPT-5.6Codex")
}

#[test]
fn accepts_both_footer_styles_for_the_configured_model() {
    assert!(ready("gpt-5.6-codex xhigh"));
    assert!(ready("› Ask Codex to do anything GPT-5.6Codexdefault·"));
    assert!(ready("› Ask Codex to do anything GPT-5.6 Codex"));
    assert!(!ready("› Ask Codex to do anything GPT-5.5 Codex"));
    assert!(!ready("GPT-5.6 Codex unavailable"));
}
