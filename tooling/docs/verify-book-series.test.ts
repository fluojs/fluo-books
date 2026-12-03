import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyBookSeries } from './verify-book-series.mjs';

const roots: string[] = [];
const pinnedFramework = JSON.parse(readFileSync(new URL('./framework-source.json', import.meta.url), 'utf8'));
const packageNames: string[] = Object.values(pinnedFramework.packages)
  .map((pkg) => (pkg as { name: string }).name);

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'fluo-book-series-'));
  roots.push(root);
  const volumes = [24, 28, 20].map((count, index) => ({
    id: `0${index + 1}-volume`,
    chapters: Array.from({ length: count }, (_, number) => ({
      number: number + 1,
      slug: `ch${String(number + 1).padStart(2, '0')}-subject`,
      packages: packageNames,
    })),
  }));
  put(root, 'book/series.json', JSON.stringify({ schemaVersion: 1, originalLanguage: 'ko', volumes }));
  put(root, 'tooling/docs/framework-source.json', JSON.stringify(pinnedFramework));
  for (const suffix of ['.ko', '']) {
    put(root, `README${suffix}.md`, '# Books\n');
    for (const directory of ['beginner', 'intermediate', 'advanced']) put(root, `book/${directory}/toc${suffix}.md`, '# Previous edition\n');
    put(root, `book/README${suffix}.md`, '# Series\n');
    put(root, `book/EDITORIAL${suffix}.md`, '# Editorial\n');
    for (const volume of volumes) {
      put(root, `book/${volume.id}/README${suffix}.md`, '# Volume\n');
      put(root, `book/${volume.id}/toc${suffix}.md`, volume.chapters.map((chapter) =>
        `[${chapter.number}](./${chapter.slug}${suffix}.md)`,
      ).join('\n'));
      for (const chapter of volume.chapters) {
        put(root, `book/${volume.id}/${chapter.slug}${suffix}.md`, [
          `<!-- book:volume=${volume.id};chapter=${String(chapter.number).padStart(2, '0')} -->`,
          '# Chapter',
          '',
          `[Contents](./toc${suffix}.md)`,
          '',
          '```ts',
          'const amount = 100;',
          '```',
          '',
        ].join('\n'));
      }
    }
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function discoveryPatterns(chapter: string): string[] {
  const config = [...chapter.matchAll(/```ts\n([\s\S]*?)\n```/g)]
    .map((match) => match[1])
    .find((code) => code?.includes('defineConfig'));
  if (!config) throw new Error('Missing executable Vitest configuration');
  const source = ts.createSourceFile('vitest.config.ts', config, ts.ScriptTarget.Latest, true);
  const exported = source.statements.find(ts.isExportAssignment);
  if (!exported || !ts.isCallExpression(exported.expression)) {
    throw new Error('Expected an exported Vitest configuration call');
  }
  const options = exported.expression.arguments[0];
  if (!options || !ts.isObjectLiteralExpression(options)) {
    throw new Error('Expected literal Vitest options');
  }
  const property = (object: ts.ObjectLiteralExpression, name: string): ts.Expression => {
    const entry = object.properties.find((candidate) =>
      ts.isPropertyAssignment(candidate) && candidate.name.getText(source) === name,
    );
    if (!entry || !ts.isPropertyAssignment(entry)) throw new Error(`Missing ${name} option`);
    return entry.initializer;
  };
  const test = property(options, 'test');
  if (!ts.isObjectLiteralExpression(test)) throw new Error('Expected literal test options');
  const includes = property(test, 'include');
  if (!ts.isArrayLiteralExpression(includes)) throw new Error('Expected include patterns');
  const patterns = includes.elements.map((element) => {
    if (!ts.isStringLiteral(element)) throw new Error('Expected a literal include glob');
    return element.text;
  });

  return patterns;
}

const discoveryPaths = [
  'src/posts/posts.test.ts',
  'src/operations/lifecycle-order.spec.ts',
  'src/pages/reading.spec.tsx',
  'test/posts.e2e.test.ts',
  'test/release-app.spec.ts',
  'test/reading.test.tsx',
];

function validDiscovery(chapter: string): boolean {
  const patterns = discoveryPatterns(chapter);
  return discoveryPaths.every((path) => patterns.some((pattern) => matchesGlob(path, pattern)))
    && !patterns.some((pattern) => matchesGlob('src/posts/posts.service.ts', pattern));
}

describe('book series verification', () => {
  it.each(['.ko', ''])('discovers test and spec files in chapter 4 (%s)', (suffix) => {
    const chapter = readFileSync(new URL(`../../book/01-fluoblog/ch04-testing-from-the-start${suffix}.md`, import.meta.url), 'utf8');
    expect(validDiscovery(chapter)).toBe(true);
    expect(validDiscovery(chapter.replaceAll('.{test,spec}.', '.test.'))).toBe(false);
    expect(() => validDiscovery(chapter.replace('include:', 'excluded:'))).toThrow();
  });

  it('allows the Korean stage before any English chapter exists', () => {
    // Given
    const root = fixture();
    rmSync(join(root, 'book/01-volume/ch01-subject.md'));
    // When
    const result = verifyBookSeries(root, { locale: 'ko' });
    // Then
    expect(result.issues).toEqual([]);
    expect(result.chapters).toBe(72);
  });

  it('rejects a missing Korean chapter', () => {
    const root = fixture();
    rmSync(join(root, 'book/01-volume/ch01-subject.ko.md'));
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toContainEqual({
      code: 'missing-file', path: 'book/01-volume/ch01-subject.ko.md',
    });
  });

  it('requires the English counterpart at the translation gate', () => {
    const root = fixture();
    rmSync(join(root, 'book/01-volume/ch01-subject.md'));
    const result = verifyBookSeries(root);
    expect(result.issues).toContainEqual({
      code: 'missing-file', path: 'book/01-volume/ch01-subject.md',
    });
  });

  it('rejects a chapter identifier that disagrees with the manifest', () => {
    const root = fixture();
    put(root, 'book/01-volume/ch01-subject.ko.md', '<!-- book:volume=01-volume;chapter=02 -->\n');
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues.some((issue) => issue.code === 'chapter-identity')).toBe(true);
  });

  it('rejects a changed executable code block in translation', () => {
    const root = fixture();
    put(root, 'book/01-volume/ch01-subject.md', [
      '<!-- book:volume=01-volume;chapter=01 -->',
      '# Chapter',
      '```ts',
      'const amount = 200;',
      '```',
    ].join('\n'));
    const result = verifyBookSeries(root);
    expect(result.issues.some((issue) => issue.code === 'code-parity')).toBe(true);
  });

  it('rejects a broken local link without requesting external URLs', () => {
    const root = fixture();
    put(root, 'book/01-volume/README.ko.md', '[Missing](./missing.ko.md)\n[External](https://example.invalid)\n');
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toContainEqual({
      code: 'broken-link',
      path: 'book/01-volume/README.ko.md',
      target: './missing.ko.md',
    });
  });

  it('rejects a table of contents that omits a declared chapter', () => {
    const root = fixture();
    put(root, 'book/01-volume/toc.ko.md', '# Contents\n');
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues.some((issue) => issue.code === 'toc-order')).toBe(true);
  });

  it('does not validate Markdown-shaped text inside executable fences as links', () => {
    const root = fixture();
    put(root, 'book/01-volume/README.ko.md', '```ts\nconst text = "[not a link](./missing.md)";\n```\n');
    expect(verifyBookSeries(root, { locale: 'ko' }).issues).toEqual([]);
  });

  it('resolves GitHub heading slugs, duplicate headings, explicit anchors and Korean self-links', () => {
    const root = fixture();
    const path = 'book/01-volume/README.ko.md';
    put(root, path, [
      '# Series',
      '## **Mixed** `Code` & [Link](https://example.invalid)',
      '## Repeat',
      '## Repeat',
      '## Repeat-1',
      '## 한글 제목',
      '',
      'Setext heading!',
      '---------------',
      '',
      '<a name="old-section"></a>',
      '<a id="another-alias"></a>',
      '',
      '[formatted](#mixed-code--link)',
      '[duplicate](#repeat-1)',
      '[collision](#repeat-1-1)',
      '[Korean](#%ED%95%9C%EA%B8%80-%EC%A0%9C%EB%AA%A9)',
      '[setext](#setext-heading)',
      '[legacy][old]',
      '<a href="#another-alias">HTML link</a>',
      '',
      '[old]: #old-section',
    ].join('\n'));
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toEqual([]);
    expect(result.fragments).toEqual({ self: 7, crossPage: 0, broken: 0 });
  });

  it('rejects missing self-fragments, duplicate suffixes, bad escapes and fake code/comment anchors', () => {
    const root = fixture();
    const path = 'book/01-volume/README.ko.md';
    const missing = ['#missing', '#repeat-2', '#%ZZ', '#fake-heading', '#fake-anchor', '#comment-anchor'];
    put(root, path, [
      '# Series',
      '## Repeat',
      '## Repeat',
      '',
      '```md',
      '## Fake heading',
      '<a id="fake-anchor"></a>',
      '[ignored](#not-a-real-link)',
      '```',
      '',
      '<!-- <a id="comment-anchor"></a> -->',
      '',
      ...missing.map((target) => `[missing](${target})`),
    ].join('\n'));
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toEqual(missing.map((target) => ({ code: 'broken-fragment', path, target })));
    expect(result.fragments).toEqual({ self: 6, crossPage: 0, broken: 6 });
  });

  it('checks EN and KO legacy TOC fragments against the actual target page anchors', () => {
    const root = fixture();
    const en = 'book/advanced/toc.md';
    const ko = 'book/advanced/toc.ko.md';
    put(root, 'book/advanced/ch11-request-pipeline.md', '## Learning Objectives\n');
    put(root, 'book/advanced/ch11-request-pipeline.ko.md', '## 학습 목표\n');
    put(root, en, '[good](ch11-request-pipeline.md#learning-objectives)\n[stale](ch11-request-pipeline.md#what-you-will-learn-in-this-chapter)\n');
    put(root, ko, '[good](/book/advanced/ch11-request-pipeline.ko.md#학습-목표)\n[stale](ch11-request-pipeline.ko.md#이-챕터에서-배우는-것)\n');
    const enIssue = { code: 'broken-fragment', path: en, target: 'ch11-request-pipeline.md#what-you-will-learn-in-this-chapter' };
    const koIssue = { code: 'broken-fragment', path: ko, target: 'ch11-request-pipeline.ko.md#이-챕터에서-배우는-것' };
    expect(verifyBookSeries(root, { locale: 'ko' }).issues).toEqual([koIssue]);
    expect(verifyBookSeries(root).issues).toEqual([koIssue, enIssue]);
    put(root, 'book/advanced/ch11-request-pipeline.md', '<a name="what-you-will-learn-in-this-chapter"></a>\n\n## Learning Objectives\n');
    put(root, 'book/advanced/ch11-request-pipeline.ko.md', '<a name="이-챕터에서-배우는-것"></a>\n\n## 학습 목표\n');
    expect(verifyBookSeries(root).issues).toEqual([]);
    put(root, 'book/advanced/ch11-request-pipeline.md', '## Learning Objectives\n');
    expect(verifyBookSeries(root).issues).toEqual([enIssue]);
  });

  it('checks a fragment in a linked page outside the selected locale and in own main URLs', () => {
    const root = fixture();
    const path = 'book/01-volume/README.ko.md';
    const target = 'https://github.com/fluojs/fluo-books/blob/main/book/01-volume/ch01-subject.md#missing';
    put(root, path, `[English](ch01-subject.md#chapter)\n[Broken](${target})\n`);
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toEqual([{ code: 'broken-fragment', path, target }]);
    expect(result.fragments).toEqual({ self: 0, crossPage: 2, broken: 1 });
  });

  it('rejects a reduced manifest rather than hiding unwritten chapters', () => {
    const root = fixture();
    put(root, 'book/series.json', JSON.stringify({ schemaVersion: 1, originalLanguage: 'ko', volumes: [] }));
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues.some((issue) => issue.code === 'manifest-shape')).toBe(true);
  });

  it('resolves legacy locale website references to the English website owner', () => {
    // Given: legacy website URLs redirect, unlike relative repository file paths.
    const root = fixture();
    put(root, 'book/01-volume/README.ko.md', [
      '[Legacy Korean URL](/ko/docs/tutorial/index)',
      '[Legacy English URL](/en/docs/tutorial/index)',
      '[Canonical URL](/docs/tutorial/index)',
      '',
    ].join('\n'));

    // When / Then: every legacy locale reference resolves to the English owner.
    expect(verifyBookSeries(root, { locale: 'ko' }).issues).toEqual([]);
  });

  it('checks canonical and legacy website fragments against the pinned MDX headings', () => {
    const root = fixture();
    const path = 'book/01-volume/README.ko.md';
    const good = [
      '/ko/docs/tutorial/index#your-destination',
      '/en/docs/tutorial#one-environment-one-application',
      '/docs/tutorial/index#how-to-follow-the-code',
      '/docs/tutorial/create-app#1-prepare-one-workspace',
      '/ko/docs/guides/messaging-workflows#redis-fan-out',
      '/docs/tutorial/index#%79our-destination',
    ];
    const bad = ['/ko/docs/tutorial/index#missing-heading', '/en/docs/tutorial#%ZZ', '/docs/tutorial/create-app#your-destination'];
    put(root, path, [...good, ...bad].map((target) => `[Link](${target})`).join('\n'));

    const result = verifyBookSeries(root, { locale: 'ko' });

    expect(result.issues).toEqual(bad.map((target) => ({ code: 'broken-link', path, target })));
  });

  it('rejects a deleted relative Korean source even when an English source exists', () => {
    const root = fixture();
    put(root, 'book/01-volume/README.ko.md', '[Legacy page path](../../apps/docs/content/docs/tutorial/index.ko.mdx)\n');
    const result = verifyBookSeries(root, { locale: 'ko' });

    expect(result.issues).toContainEqual({
      code: 'broken-link',
      path: 'book/01-volume/README.ko.md',
      target: '../../apps/docs/content/docs/tutorial/index.ko.mdx',
    });
  });

  it('rejects an unclosed Markdown fence', () => {
    const root = fixture();
    put(root, 'book/01-volume/README.ko.md', '```ts\nconst amount = 100;\n');
    expect(verifyBookSeries(root, { locale: 'ko' }).issues.some((issue) => issue.code === 'markdown-fence')).toBe(true);
  });

  it('rejects heading-level divergence independently of code parity', () => {
    const root = fixture();
    const path = 'book/01-volume/ch01-subject.md';
    put(root, path, readFileSync(join(root, path), 'utf8').replace('# Chapter', '## Chapter'));
    expect(verifyBookSeries(root).issues).toContainEqual({ code: 'heading-parity', path });
  });

  it('rejects an unknown package and an unmapped public package', () => {
    const root = fixture();
    const path = 'tooling/docs/framework-source.json';
    const framework = JSON.parse(readFileSync(join(root, path), 'utf8'));
    framework.packages = { 'packages/new/package.json': { name: '@fluojs/new' } };
    put(root, path, JSON.stringify(framework));
    const result = verifyBookSeries(root);
    expect(result.issues).toContainEqual({ code: 'unknown-package', path: 'book/series.json', target: '@fluojs/core' });
    expect(result.issues).toContainEqual({ code: 'unmapped-package', path: 'book/series.json', target: '@fluojs/new' });
  });

  it('rejects package inventory and coverage reduced together at the same source pin', () => {
    const root = fixture();
    const path = 'tooling/docs/framework-source.json';
    const framework = JSON.parse(readFileSync(join(root, path), 'utf8'));
    const manifestPath = 'book/series.json';
    const manifest = JSON.parse(readFileSync(join(root, manifestPath), 'utf8'));
    delete framework.packages['packages/core/package.json'];
    for (const volume of manifest.volumes) {
      for (const chapter of volume.chapters) {
        chapter.packages = chapter.packages.filter((name: string) => name !== '@fluojs/core');
      }
    }
    put(root, path, JSON.stringify(framework));
    put(root, manifestPath, JSON.stringify(manifest));

    const result = verifyBookSeries(root);

    expect(result.issues).toContainEqual({ code: 'framework-evidence', path });
  });

  it('rejects a changed package manifest object ID at the same source pin', () => {
    const root = fixture();
    const path = 'tooling/docs/framework-source.json';
    const framework = JSON.parse(readFileSync(join(root, path), 'utf8'));
    framework.packages['packages/core/package.json'].oid = framework.packages['packages/cli/package.json'].oid;
    put(root, path, JSON.stringify(framework));

    const result = verifyBookSeries(root);

    expect(result.issues).toContainEqual({ code: 'framework-evidence', path });
  });

  it('rejects changed framework revisions, deleted paths and unknown anchors independently', () => {
    const root = fixture();
    const evidencePath = 'tooling/docs/framework-source.json';
    const framework = JSON.parse(readFileSync(join(root, evidencePath), 'utf8'));
    framework.paths = { 'docs/example.md': { kind: 'blob', anchors: ['known'] } };
    put(root, evidencePath, JSON.stringify(framework));
    const page = 'book/01-volume/README.ko.md';
    const prefix = 'https://github.com/fluojs/fluo/blob/';
    const good = `${prefix}${framework.sourceCommit}/docs/example.md#known`;
    const bad = [good.replace(framework.sourceCommit, 'main'), good.replace('example.md', 'deleted.md'), good.replace('known', 'missing')];
    put(root, page, [good, ...bad].map((target) => `[Link](${target})`).join('\n'));
    const result = verifyBookSeries(root, { locale: 'ko' });
    expect(result.issues).toEqual(bad.map((target) => ({ code: 'broken-link', path: page, target })));
  });

  it('fails closed without the pinned framework evidence', () => {
    const root = fixture();
    const path = 'tooling/docs/framework-source.json';
    rmSync(join(root, path));
    expect(verifyBookSeries(root).issues).toEqual([{ code: 'missing-file', path }]);
  });
});
