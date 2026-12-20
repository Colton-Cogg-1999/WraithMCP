import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { LoadedLocaleCatalog } from "../adapters/registry.js";
import type { FormatAdapter, LocaleEntry } from "../formats/types.js";
import { GettextPoFormatAdapter } from "../formats/po.js";
import type { CheckIssue } from "./types.js";

type Stamp = { commit: string; date: string; order: number };
type Tracked = {
  key: string;
  local: string;
  locale: string;
  file: string;
  value: string;
  stamp?: Stamp;
  seen?: boolean;
};
type Delta = { before: string; after: string; from: string; to: string };
type Revision = { stamp: Stamp; files: Delta[] };

function fingerprint(entry: LocaleEntry, cosmetic = false) {
  // Normalize decoded values only. Retain variant names and ignore file layout,
  // even in a bulk rewrite that also contains a genuine wording change.
  const text = (v: string) => (cosmetic ? v.toLowerCase().replace(/[\p{P}\s]/gu, "") : v);
  return JSON.stringify([
    text(entry.value),
    Object.entries(entry.plurals ?? {})
      .sort()
      .map(([k, v]) => [k, text(v)]),
  ]);
}

// Raw records are NUL-separated, including both paths of a rename. First-parent
// order dates changes when they landed on this branch, even with skewed clocks.
function revisions(raw: string): Revision[] {
  const tokens = raw.split("\0");
  const log: Revision[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].trim();
    if (!token) continue;
    if (!token.startsWith(":")) {
      const [commit, date] = token.split(" ");
      log.push({ stamp: { commit, date, order: log.length }, files: [] });
      continue;
    }
    const [, , before, after, status] = token.split(" ");
    const from = tokens[++i];
    const to = status.startsWith("R") ? tokens[++i] : from;
    log[log.length - 1].files.push({ before, after, from, to });
  }
  return log;
}

export function catalogHistory(
  root: string,
  format: FormatAdapter,
  source: string,
  catalogs: Map<string, LoadedLocaleCatalog>,
  issues: CheckIssue[],
  experiment?: { reasons: string[] },
) {
  const reasons = experiment?.reasons ?? [];
  const byKey = new Map<string, Map<string, CheckIssue[]>>();
  if (!experiment)
    for (const issue of issues) {
      if (issue.severity !== "error" || !issue.key || !issue.locale) continue;
      if (!byKey.has(issue.key)) byKey.set(issue.key, new Map());
      const locales = byKey.get(issue.key)!;
      if (!locales.has(issue.locale)) locales.set(issue.locale, []);
      locales.get(issue.locale)!.push(issue);
    }
  if (!experiment && !byKey.size) return;
  let cwd = root;
  while (!fs.existsSync(path.join(cwd, ".git"))) {
    if (path.dirname(cwd) === cwd) {
      reasons.push("Experimental stale detection requires a Git checkout.");
      return;
    }
    cwd = path.dirname(cwd);
  }
  const git = (args: string[], input?: string) =>
    execFileSync("git", args, {
      cwd,
      input,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
      maxBuffer: 128 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
  let temp: string | undefined;
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true") {
      reasons.push(
        "Git history is shallow. Run git fetch --unshallow or set actions/checkout fetch-depth: 0, then rerun check.",
      );
      return;
    }
    if (!git(["rev-list", "-1", "--all"]).length) {
      reasons.push("Experimental stale detection needs committed catalog history.");
      return;
    }
    const active = new Map<string, Tracked[]>();
    const sources = new Map<string, Tracked>();
    const targets: Tracked[] = [];
    for (const [locale, catalog] of catalogs) {
      for (const [key, entry] of catalog.entries) {
        if (!experiment && (!byKey.has(key) || (locale !== source && !byKey.get(key)?.has(locale)))) continue;
        if (!entry.file || catalog.ambiguous?.has(key)) continue;
        if (locale !== source && (!sources.has(key) || (!entry.value.trim() && !entry.plurals))) continue;
        const file = path.relative(cwd, entry.file).split(path.sep).join("/");
        const item: Tracked = {
          key,
          local: catalog.localKeys?.get(key) ?? key,
          locale,
          file,
          value: fingerprint(entry, !!experiment && locale === source),
        };
        if (locale === source) sources.set(key, item);
        else targets.push(item);
        if (!active.has(file)) active.set(file, []);
        active.get(file)!.push(item);
      }
    }
    if (!targets.length) return;
    const log = revisions(
      git([
        "log",
        "--first-parent",
        "--diff-merges=first-parent",
        "--raw",
        "-z",
        "--no-abbrev",
        "--format=%x00%H %cI",
        "-M",
        "HEAD",
        "--",
        ...format.extensions.map((ext) => "*" + ext),
      ]).toString(),
    );
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-history-"));
    const empty = (id: string) => /^0+$/.test(id);
    // Read objects in bounded batches. Only private temporary files are passed
    // to adapters, never check out old trees or execute a historical project.
    for (let start = 0; start < log.length && active.size; start += 32) {
      const chunk = log.slice(start, start + 32);
      const blobs = new Map<string, Buffer>();
      const load = (ids: string[]) => {
        const wanted = [...new Set(ids.filter((id) => !empty(id) && !blobs.has(id)))];
        if (!wanted.length) return;
        const buf = git(["cat-file", "--batch"], wanted.join("\n") + "\n");
        let pos = 0;
        for (const id of wanted) {
          const end = buf.indexOf(10, pos);
          const [hash, type, size] = buf.toString("ascii", pos, end).split(" ");
          if (hash !== id || type !== "blob") throw new Error("Missing catalog blob");
          blobs.set(id, buf.subarray(end + 1, end + 1 + Number(size)));
          pos = end + 2 + Number(size);
        }
      };
      const ids = chunk.flatMap((rev) =>
        rev.files.filter((f) => active.has(f.to)).flatMap((f) => [f.before, f.after]),
      );
      for (let i = 0; i < ids.length; i += 64) load(ids.slice(i, i + 64));
      for (const { stamp, files } of chunk) {
        const cache = new Map<string, Map<string, LocaleEntry>>();
        const unreadable = new Set<string>();
        const entries = (id: string, file: string, locale: string) => {
          if (empty(id)) return undefined;
          const token = id + "#" + locale;
          if (!cache.has(token)) {
            load([id]);
            const scratch = path.join(temp!, "catalog" + path.extname(file));
            fs.writeFileSync(scratch, blobs.get(id)!);
            try {
              const data =
                locale === source && format instanceof GettextPoFormatAdapter
                  ? format.readSourceFromMsgids(scratch, locale)
                  : format.readFile(scratch, locale);
              cache.set(token, data.entries);
            } catch {
              unreadable.add(token);
              cache.set(token, new Map());
              reasons.push(
                `Cannot parse historical catalog ${file} (blob ${id.slice(0, 12)}). Git history coverage is incomplete.`,
              );
            }
          }
          return cache.get(token);
        };
        const pending = new Map<string, Tracked[]>();
        for (const f of files) {
          const items = active.get(f.to);
          if (!items) continue;
          active.delete(f.to);
          for (const item of items) {
            const { local, locale, value } = item;
            if (!item.seen) {
              const head = entries(f.after, f.to, locale)?.get(local);
              // An uncommitted edit is not attributable to an earlier commit.
              if (!head || fingerprint(head, !!experiment && locale === source) !== value) continue;
              item.seen = true;
            }
            let prev = entries(f.before, f.from, locale)?.get(local);
            let from = f.from;
            if (unreadable.has(f.before + "#" + locale)) continue;
            if (!prev) {
              // A split/merge may not reach Git's rename threshold. Only
              // follow a unique removal in the same language in this commit.
              const sameLocale = (p: string) => p.toLowerCase().split(/[/.]/).includes(locale.toLowerCase());
              const moves = files.filter(
                (g) =>
                  g !== f &&
                  !empty(g.before) &&
                  sameLocale(g.from) &&
                  entries(g.before, g.from, locale)?.has(local) &&
                  !entries(g.after, g.to, locale)?.has(local),
              );
              if (moves.length === 1) {
                from = moves[0].from;
                prev = entries(moves[0].before, from, locale)?.get(local);
              }
            }
            if (!prev || fingerprint(prev, !!experiment && locale === source) !== value) item.stamp = stamp;
            else {
              if (!pending.has(from)) pending.set(from, []);
              pending.get(from)!.push(item);
            }
          }
        }
        for (const [file, items] of pending) active.set(file, items);
      }
    }

    for (const item of targets) {
      const src = sources.get(item.key)?.stamp,
        tgt = item.stamp;
      if (!src || !tgt) continue;
      const history = {
        source: { commit: src.commit, date: src.date },
        translation: { commit: tgt.commit, date: tgt.date },
      };
      const cause = `source changed in ${src.commit.slice(0, 12)} on ${src.date.slice(0, 10)}; translation last updated ${tgt.date.slice(0, 10)} in ${tgt.commit.slice(0, 12)}`;
      if (experiment && src.order < tgt.order) {
        issues.push({
          code: "git_stale",
          severity: "warning",
          key: item.key,
          locale: item.locale,
          file: path.relative(root, path.join(cwd, item.file)),
          message: `[${item.locale}] ${item.key}: ${cause}. Review the translation.`,
          details: history,
        });
      }
      for (const issue of byKey.get(item.key)?.get(item.locale) ?? []) {
        issue.details = { ...issue.details, history };
        issue.message += " " + cause + ".";
      }
    }
  } catch (err) {
    reasons.push(
      "Unable to verify Git history. Check Git availability and catalog history. " +
        (err instanceof Error ? err.message.split("\n")[0].slice(0, 150) : ""),
    );
  } finally {
    if (temp) fs.rmSync(temp, { force: true, recursive: true, maxRetries: 2 });
  }
}
