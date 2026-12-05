Rust build-mode:none reports two extraction warnings for valid native test sources with CodeQL CLI 2.27.6 / codeql-action v4.39.5. Both original integration targets pass the complete native test sweep on Linux, macOS and Windows. We keep extraction warnings fatal, so these failures block our security gate.

Original evidence: https://github.com/link-assistant/router/actions/runs/47454025685/job/145464224214

The complete workflow log contains exactly these two warnings (lines 40243–40244 in the downloaded `gh run view --log` output): an inactive `compile_error!` expansion and an unresolved exported macro call outside a constant body. Original source at the tested head:

- https://github.com/link-assistant/router/blob/ed0f5cfd5ad7db2fad0e24901a3afd41d42f6d85/rust/tests/translation_active_conditional_source_draft.rs
- https://github.com/link-assistant/router/blob/ed0f5cfd5ad7db2fad0e24901a3afd41d42f6d85/rust/tests/translation_expression_block_scopes.rs

The two small cases are:

```rust
#[cfg_attr(all(), cfg(any()), doc = "absent")]
compile_error!("inactive conditional item must not expand");

#[test]
fn inactive_item_is_absent() {}
```

`all()` is true and `any()` is false, so this item is unconditionally absent. Expected: no macro-expansion warning. Actual: the extractor tries to expand `compile_error!`.

```rust
const EXPORTED_OBSERVATION: u8 = {
    #[macro_export]
    macro_rules! scope_exported_bang {
        () => { 11_u8 };
    }
    scope_exported_bang!()
};

#[test]
fn an_explicit_export_is_global() {
    assert_eq!(EXPORTED_OBSERVATION, 11);
    assert_eq!(scope_exported_bang!(), 11);
}
```

Expected: both calls resolve. Actual: the call in the test is reported as an unresolved macro expansion. The checked-in full native targets have already passed the linked CI; these reduced snippets are supplied from source review and have not separately been compiled locally.

Source review of the released extractor at https://github.com/github/codeql/blob/ddc0325ff08acb437bfaf503904ab96360fb169a/rust/extractor/src/translate/base.rs#L487-L519 finds direct `cfg` handling without recursive `cfg_attr` evaluation. For the block export, https://github.com/rust-lang/rust-analyzer/issues/16490#issuecomment-1925896635 describes a related intentional rust-analyzer limitation. Applying that explanation to a constant body is an inference, rather than a separately proven upstream root cause.

Our downstream PR https://github.com/link-assistant/router/pull/853 drafts an explicit analysis-only workaround: exact-source-hash-bound equivalents for these two closed expressions, original native targets retained, the equivalent forms additionally checked in native CI, and original bytes restored after analysis. No extraction warning is accepted or filtered. That workaround is not an upstream semantic fix and is pending receiving CI at the time of this report. Correct extraction of the original sources would allow removing it.

Would you prefer separate issues for the cfg-attribute and block-export cases?
