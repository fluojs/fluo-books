import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { parseFragment } from 'parse5';

function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function headingText(node) {
  if (node.type === 'html') return '';
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  if (node.type === 'break') return '\n';
  return node.value ?? (node.children ?? []).map(headingText).join('');
}

function parseNavigation(text) {
  const tree = fromMarkdown(text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const definitions = new Map();
  walk(tree, (node) => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  });
  const slugger = new GithubSlugger();
  const anchors = new Set();
  const links = [];
  function readHtml(node) {
    const attrs = new Map((node.attrs ?? []).map(({ name, value }) => [name, value]));
    if (attrs.has('id')) anchors.add(attrs.get('id'));
    if (node.tagName === 'a') {
      if (attrs.has('name')) anchors.add(attrs.get('name'));
      if (attrs.has('href')) links.push(attrs.get('href'));
    }
    for (const child of node.childNodes ?? []) readHtml(child);
  }
  walk(tree, (node) => {
    if (node.type === 'heading') anchors.add(slugger.slug(headingText(node)));
    if (node.type === 'link' || node.type === 'image') links.push(node.url);
    if (node.type === 'linkReference' || node.type === 'imageReference') {
      const url = definitions.get(node.identifier);
      if (url !== undefined) links.push(url);
    }
    if (node.type === 'html') readHtml(parseFragment(node.value));
  });
  return { anchors, links };
}

function parseMarkdown(text) {
  const blocks = [];
  const plain = [];
  let fence;
  for (const line of text.split('\n')) {
    if (fence) {
      if (new RegExp(`^ {0,3}${fence.character}{${fence.length},}[ \\t]*$`).test(line)) {
        blocks.push({ info: fence.info, code: fence.lines.join('\n') });
        fence = undefined;
      } else {
        fence.lines.push(line);
      }
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (opening) {
      fence = {
        character: opening[1][0],
        length: opening[1].length,
        info: opening[2],
        lines: [],
      };
    } else {
      plain.push(line);
    }
  }
  const prose = plain.join('\n');
  return {
    blocks,
    unclosed: fence !== undefined,
    ...parseNavigation(text),
    headings: [...prose.matchAll(/^(#{1,6}) /gmu)].map((match) => match[1].length),
  };
}

function decodeLinkPart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function verifyBookSeries(repoRoot, { locale = 'both' } = {}) {
  const root = resolve(repoRoot);
  const locales = locale === 'ko' ? ['ko'] : ['ko', 'en'];
  const manifestPath = 'book/series.json';
  if (!existsSync(join(root, manifestPath))) {
    return { chapters: 0, locales, issues: [{ code: 'missing-file', path: manifestPath }] };
  }
  const evidencePath = 'tooling/docs/framework-source.json';
  if (!existsSync(join(root, evidencePath))) {
    return { chapters: 0, locales, issues: [{ code: 'missing-file', path: evidencePath }] };
  }
  const framework = JSON.parse(readFileSync(join(root, evidencePath), 'utf8'));
  const sourceCommit = '984140aec8e1cab4d6c84da27bc2c8fa75a33d51';
  const sourceTree = '892851c4718b15292086771c5969e1c5f1615e97';
  if (framework.sourceCommit !== sourceCommit || framework.sourceTree !== sourceTree || !framework.paths || !framework.packages) {
    return { chapters: 0, locales, issues: [{ code: 'framework-evidence', path: evidencePath }] };
  }
  const issues = [];
  // Derived independently from every packages/*/package.json blob in sourceCommit.
  const packageInventory = Object.keys(framework.packages).sort().map((path) => {
    const pkg = framework.packages[path];
    return [path, pkg?.name, pkg?.private, pkg?.oid];
  });
  const packageDigest = createHash('sha256').update(JSON.stringify(packageInventory)).digest('hex');
  if (packageDigest !== '9107e4019f7b890816e70fbf8c9a4090ef5492b6bb7a27c9da7751df27350cf2') {
    issues.push({ code: 'framework-evidence', path: evidencePath });
  }
  const manifest = JSON.parse(readFileSync(join(root, manifestPath), 'utf8'));
  const counts = [24, 28, 20];
  const valid = manifest?.schemaVersion === 1
    && manifest.originalLanguage === 'ko'
    && Array.isArray(manifest.volumes)
    && manifest.volumes.length === counts.length
    && manifest.volumes.every((volume, index) =>
      typeof volume?.id === 'string'
      && /^\d{2}-[a-z0-9-]+$/u.test(volume.id)
      && Array.isArray(volume.chapters)
      && volume.chapters.length === counts[index]
      && volume.chapters.every((chapter, chapterIndex) =>
        chapter?.number === chapterIndex + 1
        && typeof chapter.slug === 'string'
        && chapter.slug.startsWith(`ch${String(chapter.number).padStart(2, '0')}-`)
        && /^ch\d{2}-[a-z0-9-]+$/u.test(chapter.slug)
        && Array.isArray(chapter.packages)
        && chapter.packages.every((name) => typeof name === 'string' && /^@fluojs\/[a-z0-9.-]+$/u.test(name))),
    )
    && new Set(manifest.volumes.map((volume) => volume.id)).size === counts.length;
  if (!valid) {
    return { chapters: 0, locales, issues: [{ code: 'manifest-shape', path: manifestPath }] };
  }

  const pages = new Map();
  const linkedPages = new Map();
  const fragments = { self: 0, crossPage: 0, broken: 0 };
  const readPage = (path) => {
    if (!existsSync(join(root, path))) {
      issues.push({ code: 'missing-file', path });
      return undefined;
    }
    const text = readFileSync(join(root, path), 'utf8');
    const parsed = parseMarkdown(text);
    if (parsed.unclosed) issues.push({ code: 'markdown-fence', path });
    pages.set(path, parsed);
    return text;
  };
  const localTarget = (page, target) => {
    const own = /^https:\/\/github\.com\/fluojs\/fluo-books\/blob\/main\/(.*)$/u.exec(target);
    if (!own && (/^[a-z][a-z0-9+.-]*:/iu.test(target) || target.startsWith('//'))) return undefined;
    const pathname = decodeLinkPart((own ? `/${own[1]}` : target).split(/[?#]/u)[0]);
    if (pathname === undefined) return null;
    if (pathname === '') return join(root, page);
    // Only website URLs redirect. Relative repository links must still exist.
    const website = /^\/(?:(?:en|ko)\/)?docs(?:\/(.*))?$/u.exec(pathname);
    if (website) {
      const stem = `apps/docs/content/docs/${website[1] ?? 'index'}`;
      return `framework:${framework.paths[`${stem}.mdx`] ? `${stem}.mdx` : `${stem}/index.mdx`}`;
    }
    return pathname.startsWith('/') ? resolve(root, `.${pathname}`) : resolve(dirname(join(root, page)), pathname);
  };

  for (const language of locales) {
    const suffix = language === 'ko' ? '.ko' : '';
    readPage(`book/README${suffix}.md`);
    readPage(`book/EDITORIAL${suffix}.md`);
    for (const volume of manifest.volumes) {
      const directory = `book/${volume.id}`;
      readPage(`${directory}/README${suffix}.md`);
      const tocPath = `${directory}/toc${suffix}.md`;
      readPage(tocPath);
      const expected = volume.chapters.map((chapter) => resolve(root, directory, `${chapter.slug}${suffix}.md`));
      const expectedSet = new Set(expected);
      const toc = pages.get(tocPath);
      if (toc) {
        const order = toc.links.map((target) => localTarget(tocPath, target)).filter((target) => expectedSet.has(target));
        if (JSON.stringify(order) !== JSON.stringify(expected)) {
          issues.push({ code: 'toc-order', path: tocPath });
        }
      }
      for (const chapter of volume.chapters) {
        const path = `${directory}/${chapter.slug}${suffix}.md`;
        const text = readPage(path);
        if (text === undefined) continue;
        const identifiers = [...text.matchAll(/<!-- book:volume=([^;]+);chapter=(\d{2}) -->/gu)];
        if (identifiers.length !== 1
          || identifiers[0][1] !== volume.id
          || Number(identifiers[0][2]) !== chapter.number) {
          issues.push({ code: 'chapter-identity', path });
        }
      }
    }
  }

  for (const language of locales) {
    const suffix = language === 'ko' ? '.ko.md' : '.md';
    const rootReadme = language === 'ko' ? 'README.ko.md' : 'README.md';
    readPage(rootReadme);
    for (const directory of ['beginner', 'intermediate', 'advanced']) {
      const base = `book/${directory}`;
      readPage(`${base}/toc${suffix}`);
      if (!existsSync(join(root, base))) continue;
      for (const name of readdirSync(join(root, base))) {
        if (name.startsWith('ch') && name.endsWith(suffix) && (language === 'ko' || !name.endsWith('.ko.md'))) readPage(`${base}/${name}`);
      }
    }
  }

  for (const [path, page] of pages) {
    for (const target of page.links) {
      const destination = localTarget(path, target);
      const match = /^https:\/\/github\.com\/fluojs\/fluo\/(blob|tree)\/([^/]+)\/([^#?]+)(?:#(.+))?$/u.exec(target);
      if (match) {
        const [, kind, revision, pathname, anchor] = match;
        const entry = framework.paths[decodeURIComponent(pathname)];
        if (revision !== sourceCommit || !entry || entry.kind !== kind || (anchor && !entry.anchors.includes(decodeURIComponent(anchor)))) {
          issues.push({ code: 'broken-link', path, target });
        }
        continue;
      }
      if (destination === undefined) continue;
      if (destination === null) {
        issues.push({ code: 'broken-link', path, target });
        continue;
      }
      if (destination.startsWith('framework:')) {
        const entry = framework.paths[destination.slice('framework:'.length)];
        const fragmentIndex = target.indexOf('#');
        const anchor = fragmentIndex === -1 ? '' : target.slice(fragmentIndex + 1);
        if (entry?.kind !== 'blob' || (anchor && !entry.anchors?.includes(decodeLinkPart(anchor)))) {
          issues.push({ code: 'broken-link', path, target });
        }
        continue;
      }
      if (!(destination === root || destination.startsWith(root + sep)) || !existsSync(destination)) {
        issues.push({ code: 'broken-link', path, target });
        continue;
      }
      const fragmentIndex = target.indexOf('#');
      if (fragmentIndex !== -1 && fragmentIndex < target.length - 1 && /\.md$/iu.test(destination)) {
        const sourcePath = join(root, path);
        if (sourcePath === destination) fragments.self++;
        else fragments.crossPage++;
        const fragment = decodeLinkPart(target.slice(fragmentIndex + 1));
        const relativePath = destination.slice(root.length + 1);
        if (!pages.has(relativePath) && !linkedPages.has(relativePath)) {
          linkedPages.set(relativePath, parseNavigation(readFileSync(destination, 'utf8')));
        }
        const linked = pages.get(relativePath) ?? linkedPages.get(relativePath);
        if (fragment === undefined || !linked.anchors.has(fragment)) {
          fragments.broken++;
          issues.push({ code: 'broken-fragment', path, target });
        }
      }
    }
    if (locale === 'both' && path.startsWith('book/') && !/^book\/(beginner|intermediate|advanced)\//u.test(path) && path.endsWith('.ko.md')) {
      const counterpartPath = path.replace(/\.ko\.md$/u, '.md');
      const counterpart = pages.get(counterpartPath);
      if (!counterpart) continue;
      if (JSON.stringify(page.blocks) !== JSON.stringify(counterpart.blocks)) {
        issues.push({ code: 'code-parity', path: counterpartPath });
      }
      if (JSON.stringify(page.headings) !== JSON.stringify(counterpart.headings)) {
        issues.push({ code: 'heading-parity', path: counterpartPath });
      }
    }
  }

  const coveredPackages = new Set(manifest.volumes.flatMap((volume) => volume.chapters.flatMap((chapter) => chapter.packages)));
  for (const name of coveredPackages) {
    const path = `packages/${name.slice('@fluojs/'.length)}/package.json`;
    if (framework.packages[path]?.name !== name) issues.push({ code: 'unknown-package', path: manifestPath, target: name });
  }
  for (const pkg of Object.values(framework.packages)) {
    if (pkg?.private !== true && pkg?.name?.startsWith('@fluojs/') && !coveredPackages.has(pkg.name)) {
      issues.push({ code: 'unmapped-package', path: manifestPath, target: pkg.name });
    }
  }
  return { chapters: counts.reduce((sum, count) => sum + count, 0), locales, issues, fragments };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 0 && !(args.length === 2 && args[0] === '--locale' && ['ko', 'both'].includes(args[1]))) {
    console.error('Usage: node tooling/docs/verify-book-series.mjs [--locale ko|both]');
    process.exitCode = 1;
  } else {
    const result = verifyBookSeries(process.cwd(), { locale: args[1] ?? 'both' });
    for (const issue of result.issues) {
      console.error(JSON.stringify(issue));
    }
    if (result.fragments) {
      const { self, crossPage, broken } = result.fragments;
      console.log(`Internal Markdown fragments: ${self + crossPage} checked (${self} self, ${crossPage} cross-page), ${broken} broken.`);
    }
    if (result.issues.length > 0) {
      console.error(`Book series verification failed: ${result.issues.length} issue(s).`);
      process.exitCode = 1;
    } else {
      console.log(`Book series verification passed: ${result.chapters} chapters, ${result.locales.join('/')}.`);
    }
  }
}
