# Fluo Books

[한국어](README.ko.md) · [Series overview](book/README.md)

Learn Fluo through three books. Start with FluoBlog, build a more complex FluoShop, then explore the framework internals.

| Book | Chapters | Start | Contents |
| --- | ---: | --- | --- |
| 1. FluoBlog | 24 | [Introduction](book/01-fluoblog/README.md) | [TOC](book/01-fluoblog/toc.md) |
| 2. FluoShop | 28 | [Introduction](book/02-fluoshop/README.md) | [TOC](book/02-fluoshop/toc.md) |
| 3. Internals | 20 | [Introduction](book/03-internals/README.md) | [TOC](book/03-internals/toc.md) |

Previous editions: [Beginner](book/beginner/toc.md), [Intermediate](book/intermediate/toc.md), [Advanced](book/advanced/toc.md).

[Editorial guide](book/EDITORIAL.md) · [Series manifest](book/series.json)

## Verification

Use Node 24.21.0 and pnpm 10.4.1:

```sh
pnpm install --frozen-lockfile
pnpm book:check:ko
pnpm book:check
pnpm test
pnpm verify
```

This is a manuscript repository, not a framework or application build. Verification checks the manuscripts and the chapter 4 Vitest test-discovery configuration. It does not build or execute 72 completed applications. Exercises requiring databases, brokers, email, or payment providers need their own environments and are not run here. Framework source, API contracts, published packages and official examples belong to [fluojs/fluo](https://github.com/fluojs/fluo); manuscript links pin their original framework commit, and the checker verifies their file and anchor evidence offline.
