### Problem

The published Rust 1.100.1 `x86_64-unknown-linux-gnu` component contains a `librustc_driver` dynamic symbol whose ordinary section index is outside the ELF section table. The original component has 44 section headers. Symbol 14041, `rust_metadata_rustc_driver_9b159dfeacae0fd8`, refers to section 48 and GNU `readelf` prints `BAD[0x30]`. Nix subsequently reports the same symbol in both the packaged component and the aggregated toolchain. The warning appears before the Router build. [Nix receiving log](https://github.com/link-assistant/router/actions/runs/47554457027) · [Previous patchelf report](https://github.com/NixOS/patchelf/issues/686#issuecomment-7436088304)

### Reproduce directly from the released component

Run in an empty temporary directory on Linux with GNU `readelf`, `tar`, `xz`, and `sha256sum`. This reads the published bytes and does not start the compiler or modify the library.

```sh
archive=rustc-1.100.1-x86_64-unknown-linux-gnu.tar.xz
driver=librustc_driver-4f6ebaf8368ebbbd.so
curl --fail --location --max-filesize 90000000 \
  "https://static.rust-lang.org/dist/2026-11-27/$archive" -o "$archive"
printf '%s  %s\n' e8e8f0a79da23a7526aea34f2da59e96ea8f51e4ef5e5a3831f71f41e63a495e "$archive" | sha256sum --check
tar -xOf "$archive" "${archive%.tar.xz}/rustc/lib/$driver" > "$driver"
sha256sum "$driver"
readelf -hW "$driver" | grep 'Number of section headers'
readelf --dyn-syms -W "$driver" | grep rust_metadata_rustc_driver_9b159dfeacae0fd8
```

The library SHA-256 is `c6941304064840a050225a7df1a20e3b062cfeea40d6ce87ab28781bc321c56f`. The original symbol line is:

```text
14041: 0000000000000000   139 OBJECT  GLOBAL DEFAULT BAD[0x30] rust_metadata_rustc_driver_9b159dfeacae0fd8
```

The published channel manifest identifies `rustc 1.100.1 (20ddd0171 2026-11-25)`. The component hash also matches the lock-pinned rust-overlay manifest. The checksum-verified Rust 1.100.0 component for the same target has the same defect. Its driver SHA-256 is `20629597820a2c395b11ffa497fd1d0a7967583694e3766158f58c32b5e538da`, the section table contains 44 headers, and dynamic symbol 14973 (`rust_metadata_rustc_driver_780372deeabf0a49`) also has `BAD[0x30]`. I have not sampled other releases or architectures. [Channel manifest](https://static.rust-lang.org/dist/channel-rust-1.100.1.toml) · [Overlay manifest](https://github.com/oxalica/rust-overlay/blob/b444040d9bdb292abbd223922d24d57f7ee8b7cd/manifests/stable/1.100.1.nix)

### Expected behavior and candidate change

Each ordinary dynamic symbol section index should name an actual section. Inspect the distribution link and stripping stages for this Rust metadata symbol to identify the first output where its section is removed or renumbered. Preserve the metadata symbol's intended section and update its index through that step. A distribution check could validate ordinary indices against the section count on the final component and report the symbol name for any invalid entry. Preserve ELF reserved-index and extended-index semantics in that check.

The observed Nix build and CLI smoke tests pass. Consumers can continue using the working package while retaining the diagnostic, or qualify another toolchain by first checking its unmodified driver and running the same platform smoke tests. Avoid manually guessing a replacement section index.
