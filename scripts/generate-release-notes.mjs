#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let tag = process.env.GITHUB_REF_NAME || '';
  let repo = process.env.GITHUB_REPOSITORY || 'ryanccj/rc-flow';

  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--tag' && argv[i + 1]) {
      tag = argv[++i];
    } else if (argv[i] === '--repo' && argv[i + 1]) {
      repo = argv[++i];
    }
  }

  if (!tag) {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    tag = `v${pkg.version}`;
  }

  return { tag, repo };
}

function git(args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function refExists(ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd: repoRoot,
      stdio: 'ignore'
    });
    return true;
  } catch {
    return false;
  }
}

function findPreviousTag(currentTag) {
  const raw = git(['tag', '--list', 'v*', '--sort=version:refname']);
  const tags = raw ? raw.split('\n').filter(Boolean) : [];
  const idx = tags.indexOf(currentTag);
  if (idx > 0) return tags[idx - 1];
  if (idx === -1 && tags.length > 0) return tags[tags.length - 1];
  return null;
}

function formatSubject(subject, repo) {
  return subject.replace(/\((#\d+(?:,\s*#\d+)*)\)/g, (_m, group) => {
    const linked = group.replace(/#(\d+)/g, (_m2, num) => `[#${num}](https://github.com/${repo}/issues/${num})`);
    return `(${linked})`;
  });
}

function main() {
  const { tag, repo } = parseArgs(process.argv);
  const prevTag = findPreviousTag(tag);
  const endRef = refExists(tag) ? tag : 'HEAD';
  const range = prevTag ? `${prevTag}..${endRef}` : endRef;

  const logRaw = git(['log', range, '--no-merges', '--pretty=format:%H%x1f%s%x1e']);
  const records = logRaw
    ? logRaw
        .split('\x1e')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const [hash, subject] = chunk.split('\x1f');
          return { hash: hash || '', subject: (subject || '').trim() };
        })
    : [];

  const buckets = {
    breaking: [],
    feat: [],
    fix: [],
    improve: [],
    other: []
  };

  const ccRegex = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/;
  const versionBumpRegex = /^v?\d+\.\d+\.\d+(?:[-+].+)?$/;

  for (const rec of records) {
    if (!rec.subject || versionBumpRegex.test(rec.subject)) continue;
    const shortHash = rec.hash.slice(0, 7);
    const hashLink = `[\`${shortHash}\`](https://github.com/${repo}/commit/${rec.hash})`;
    const match = ccRegex.exec(rec.subject);

    if (!match) {
      buckets.other.push(`- ${formatSubject(rec.subject, repo)} (${hashLink})`);
      continue;
    }

    const [, type, scope, bang, desc] = match;
    const scopePrefix = scope ? `**${scope}**: ` : '';
    const line = `- ${scopePrefix}${formatSubject(desc, repo)} (${hashLink})`;

    if (bang) {
      buckets.breaking.push(line);
    } else if (type === 'feat') {
      buckets.feat.push(line);
    } else if (type === 'fix') {
      buckets.fix.push(line);
    } else if (type === 'perf' || type === 'refactor') {
      buckets.improve.push(line);
    } else {
      buckets.other.push(line);
    }
  }

  const sections = [];
  if (buckets.breaking.length > 0) {
    sections.push(`## Breaking Changes\n\n${buckets.breaking.join('\n')}`);
  }
  if (buckets.feat.length > 0) {
    sections.push(`## Features\n\n${buckets.feat.join('\n')}`);
  }
  if (buckets.fix.length > 0) {
    sections.push(`## Bug Fixes\n\n${buckets.fix.join('\n')}`);
  }
  if (buckets.improve.length > 0) {
    sections.push(`## Improvements & Refactoring\n\n${buckets.improve.join('\n')}`);
  }
  if (buckets.other.length > 0) {
    sections.push(`## Documentation & Maintenance\n\n${buckets.other.join('\n')}`);
  }

  if (sections.length === 0) {
    sections.push(`Release \`${tag}\`.`);
  }

  if (prevTag) {
    sections.push(
      `**Full Changelog**: https://github.com/${repo}/compare/${prevTag}...${tag}`
    );
  }

  process.stdout.write(`${sections.join('\n\n')}\n`);
}

main();
