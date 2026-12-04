/**
 * @name Locations of ill-formed Rust type mentions
 * @description Locates the source nodes behind the analyzer's aggregate warning.
 * @kind table
 * @id router/diagnostics/rust-type-mentions
 */

import rust
import codeql.rust.internal.typeinference.TypeMention
import codeql.rust.internal.typeinference.TypeInferenceConsistency

from TypeMention mention
where illFormedTypeMention(mention)
select mention.getLocation().getFile().getRelativePath(),
  mention.getLocation().getStartLine(), mention.getLocation().getStartColumn(), mention.toString()
