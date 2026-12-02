# Framework reference evidence

`framework-source.json` is an offline index of the framework files, directories,
heading anchors, and package manifests referenced by the imported manuscripts.
Its source is `fluojs/fluo` commit
`984140aec8e1cab4d6c84da27bc2c8fa75a33d51` (root Git tree
`892851c4718b15292086771c5969e1c5f1615e97`).

The evidence was extracted from that commit's `git ls-tree -r` inventory, file
and directory object IDs, heading anchors in the referenced blobs, and every
tracked `packages/*/package.json` manifest. It describes that commit, not the
framework's mutable `main` branch. Framework path and anchor references in book
links must match this index and revision. To add or update framework references,
verify the corresponding objects and anchors in the pinned source checkout;
update both the evidence and the evidence's revision if the source pin changes.

The series checker retains the original chapter manifest, identity, local link,
TOC ordering, fence, bilingual code/heading parity and package coverage checks.
Internal Markdown fragments are resolved against the target page's GitHub-style
heading slugs (including repeated headings) and explicit HTML `id`/`name`
anchors. This includes self-links, percent-encoded fragments, relative and
repository-root paths, reference-style links, and this repository's `main` blob
URLs. Markdown examples inside code blocks and comments are not navigation.
An unresolved fragment is reported as `broken-fragment`; the checker prints
the number of checked and broken fragment links.

Legacy TOCs link to current headings, with named compatibility anchors placed
at the equivalent sections when old headings were renamed or translated.
Obsolete labels that described removed or replaced learning material are not
treated as aliases for misleading destinations.

The tests additionally inspect the actual chapter 4 Vitest configuration in
both languages and exercise failure cases. The chapter 4 test checks discovery
patterns, not a deployed FluoBlog or the framework plugin/bootstrap.
