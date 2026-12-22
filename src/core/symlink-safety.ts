import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface SymlinkHop {
  linkPath: string;
  rawTarget: string;
  resolvedTarget: string;
}

export interface PathResolutionTrace {
  inputPath: string;
  finalPath: string;
  exists: boolean;
  finalStat?: Stats;
  hasCycle: boolean;
  traversedPaths: Set<string>;
  symlinkHops: SymlinkHop[];
}

export interface CanonicalEntryLocation {
  canonicalPath: string;
  parentTrace: PathResolutionTrace;
}

export type CycleConflictReason =
  | 'parent-cycle'
  | 'target-cycle'
  | 'target-traverses-link'
  | 'link-inside-target';

export interface CycleConflictResult {
  isConflict: boolean;
  reason?: CycleConflictReason;
  detail?: string;
  linkLocation: CanonicalEntryLocation;
  targetTrace: PathResolutionTrace;
}

function isErrWithCode(err: unknown): err is NodeJS.ErrnoException {
  return typeof err === 'object' && err !== null && 'code' in err;
}

/**
 * Call `fs.lstat` without throwing on missing entries (`ENOENT` / `ENOTDIR`).
 * Never follows the final path component.
 */
export async function lstatSafe(targetPath: string): Promise<Stats | undefined> {
  try {
    return await fs.lstat(targetPath);
  } catch (err) {
    if (isErrWithCode(err) && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return undefined;
    }
    throw err;
  }
}

/**
 * Returns true if `candidatePath` is identical to `basePath` or strictly nested inside `basePath`.
 */
export function isSameOrDescendantPath(basePath: string, candidatePath: string): boolean {
  const rel = path.relative(basePath, candidatePath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Returns true if `candidatePath` is strictly nested inside `basePath` (not equal).
 */
export function isStrictDescendantPath(basePath: string, candidatePath: string): boolean {
  const rel = path.relative(basePath, candidatePath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Walk `inputPath` component-by-component like POSIX `namei`, expanding both
 * ancestor and leaf symlinks up to `maxHops`.
 *
 * - Never throws on dangling symlinks (`ENOENT`) or symlink loops (`ELOOP`).
 * - Uniformly canonicalizes OS-level ancestor symlinks (e.g. macOS `/var` -> `/private/var`).
 * - Records every visited canonical path (including dangling targets) in `traversedPaths`.
 */
export async function resolvePathTrace(
  inputPath: string,
  maxHops = 40
): Promise<PathResolutionTrace> {
  const absInput = path.resolve(inputPath);
  const parsed = path.parse(absInput);

  let root = parsed.root;
  let currentParts: string[] = [];
  let queue = absInput
    .slice(root.length)
    .split(path.sep)
    .filter((s) => s.length > 0);

  const traversedPaths = new Set<string>([root]);
  const symlinkHops: SymlinkHop[] = [];
  const seenStates = new Set<string>();

  let hops = 0;
  let hasCycle = false;
  let exists = true;
  let finalStat: Stats | undefined;
  let missingOrNotDir = false;

  if (queue.length === 0) {
    finalStat = await lstatSafe(root);
    exists = Boolean(finalStat);
  }

  while (queue.length > 0) {
    const seg = queue.shift()!;
    if (seg === '' || seg === '.') continue;

    if (seg === '..') {
      if (!missingOrNotDir) {
        if (currentParts.length > 0) {
          currentParts.pop();
        }
        const cur = path.join(root, ...currentParts);
        traversedPaths.add(cur);
        if (queue.length === 0) {
          finalStat = await lstatSafe(cur);
          exists = Boolean(finalStat);
        }
      } else {
        currentParts.push('..');
        traversedPaths.add(path.join(root, ...currentParts));
      }
      continue;
    }

    const next = path.join(root, ...currentParts, seg);
    traversedPaths.add(next);

    if (missingOrNotDir) {
      currentParts.push(seg);
      continue;
    }

    const stat = await lstatSafe(next);
    if (!stat) {
      missingOrNotDir = true;
      exists = false;
      finalStat = undefined;
      currentParts.push(seg);
      continue;
    }

    if (stat.isSymbolicLink()) {
      hops += 1;
      const stateKey = `${next}\0${queue.join(path.sep)}`;
      if (seenStates.has(stateKey) || hops > maxHops) {
        hasCycle = true;
        exists = false;
        finalStat = undefined;
        currentParts.push(seg);
        break;
      }
      seenStates.add(stateKey);

      const rawTarget = await fs.readlink(next);
      const resolvedTarget = path.resolve(path.dirname(next), rawTarget);
      symlinkHops.push({ linkPath: next, rawTarget, resolvedTarget });

      if (path.isAbsolute(rawTarget)) {
        const targetParsed = path.parse(rawTarget);
        root = targetParsed.root;
        currentParts = [];
        const rawSegs = rawTarget
          .slice(root.length)
          .split(/[\\/]+/)
          .filter((s) => s.length > 0);
        queue = [...rawSegs, ...queue];
        traversedPaths.add(root);
      } else {
        const rawSegs = rawTarget.split(/[\\/]+/).filter((s) => s.length > 0);
        queue = [...rawSegs, ...queue];
      }

      if (queue.length === 0) {
        const cur = path.join(root, ...currentParts);
        finalStat = await lstatSafe(cur);
        exists = Boolean(finalStat);
      }
      continue;
    }

    currentParts.push(seg);
    if (queue.length === 0) {
      finalStat = stat;
      exists = true;
    } else if (!stat.isDirectory()) {
      missingOrNotDir = true;
      exists = false;
      finalStat = undefined;
    }
  }

  const finalPath = path.join(root, ...currentParts);
  traversedPaths.add(finalPath);

  return {
    inputPath: absInput,
    finalPath,
    exists,
    finalStat,
    hasCycle,
    traversedPaths,
    symlinkHops
  };
}

/**
 * Canonicalize all ancestor symlinks of `entryPath` WITHOUT expanding the leaf entry itself.
 */
export async function canonicalizeEntryLocation(entryPath: string): Promise<CanonicalEntryLocation> {
  const absEntry = path.resolve(entryPath);
  const parentDir = path.dirname(absEntry);
  const baseName = path.basename(absEntry);
  const parentTrace = await resolvePathTrace(parentDir);
  const canonicalPath = baseName ? path.join(parentTrace.finalPath, baseName) : parentTrace.finalPath;
  return { canonicalPath, parentTrace };
}

function formatRelativeToRoot(canonicalRoot: string, targetPath: string): string {
  const rel = path.relative(canonicalRoot, targetPath);
  if (rel === '') return '.';
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return rel;
  return targetPath;
}

function formatHopSummary(canonicalRoot: string, trace: PathResolutionTrace): string {
  if (trace.symlinkHops.length === 0) {
    return formatRelativeToRoot(canonicalRoot, trace.finalPath);
  }
  const relevantHops = trace.symlinkHops.filter((h) =>
    isSameOrDescendantPath(canonicalRoot, h.linkPath)
  );
  const hopsToShow = relevantHops.length > 0 ? relevantHops : trace.symlinkHops;
  return hopsToShow
    .map((h) => `${formatRelativeToRoot(canonicalRoot, h.linkPath)} -> ${h.rawTarget}`)
    .join(', ');
}

/**
 * Detect whether creating or replacing symlink `linkPath -> targetRelative`
 * would alias `linkPath`, traverse `linkPath` (causing data loss or `ELOOP`),
 * or point into an existing symlink cycle.
 */
export async function detectLinkCycleConflict(
  rootDir: string,
  linkPath: string,
  targetRelative: string
): Promise<CycleConflictResult> {
  const absRoot = path.resolve(rootDir);
  const rootTrace = await resolvePathTrace(absRoot);
  const canonicalRoot = rootTrace.finalPath;

  const absLink = path.resolve(absRoot, linkPath);
  const absTarget = path.resolve(path.dirname(absLink), targetRelative);

  const linkLocation = await canonicalizeEntryLocation(absLink);
  const targetTrace = await resolvePathTrace(absTarget);

  if (linkLocation.parentTrace.hasCycle) {
    return {
      isConflict: true,
      reason: 'parent-cycle',
      detail: `Symlink cycle detected in ancestor directory of ${linkPath} (${formatHopSummary(
        canonicalRoot,
        linkLocation.parentTrace
      )}). Break the symlink loop manually before running \`rc link\`.`,
      linkLocation,
      targetTrace
    };
  }

  if (targetTrace.hasCycle) {
    return {
      isConflict: true,
      reason: 'target-cycle',
      detail: `Symlink cycle detected while resolving target ${targetRelative} (${formatHopSummary(
        canonicalRoot,
        targetTrace
      )}). Break the symlink loop manually before running \`rc link\`.`,
      linkLocation,
      targetTrace
    };
  }

  const hitsLinkOrDescendant = Array.from(targetTrace.traversedPaths).some((visited) =>
    isSameOrDescendantPath(linkLocation.canonicalPath, visited)
  );

  if (hitsLinkOrDescendant) {
    const targetCanonical = (await canonicalizeEntryLocation(absTarget)).canonicalPath;
    const targetLeafStat = await lstatSafe(targetCanonical);
    const linkLeafStat = await lstatSafe(linkLocation.canonicalPath);
    const relTarget = formatRelativeToRoot(canonicalRoot, targetCanonical);

    // Provide exact safe migration command for direct regular-file reverse symlinks
    if (
      targetLeafStat?.isSymbolicLink() &&
      linkLeafStat?.isFile() &&
      !linkLeafStat.isSymbolicLink() &&
      targetTrace.finalPath === linkLocation.canonicalPath
    ) {
      return {
        isConflict: true,
        reason: 'target-traverses-link',
        detail: `Reverse symlink detected (${relTarget} -> ${linkPath}): linking ${linkPath} -> ${targetRelative} would delete ${linkPath} and create a symlink cycle. To fix safely without losing content: rm ${relTarget} && mv ${linkPath} ${relTarget} && rc link`,
        linkLocation,
        targetTrace
      };
    }

    const chainSummary = formatHopSummary(canonicalRoot, targetTrace);
    return {
      isConflict: true,
      reason: 'target-traverses-link',
      detail: `Reverse or aliasing symlink detected: target ${targetRelative} resolves through ${linkPath} (${chainSummary}). Refused to prevent data loss or symlink cycle; resolve the symlink conflict manually before running \`rc link\`.`,
      linkLocation,
      targetTrace
    };
  }

  if (isStrictDescendantPath(targetTrace.finalPath, linkLocation.canonicalPath)) {
    return {
      isConflict: true,
      reason: 'link-inside-target',
      detail: `Directory cycle detected: ${linkPath} lies inside resolved target ${formatRelativeToRoot(
        canonicalRoot,
        targetTrace.finalPath
      )}. Refused to prevent recursive symlink loop; resolve manually before running \`rc link\`.`,
      linkLocation,
      targetTrace
    };
  }

  return {
    isConflict: false,
    linkLocation,
    targetTrace
  };
}
