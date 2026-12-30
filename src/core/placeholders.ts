// Plural count comparisons adapted from Polygo src/check/plurals.rs.
// Copyright (c) 2026 Atanas Angelov. MIT license, see THIRD_PARTY_NOTICES.md.
import type { BlockingRule } from "./types.js";
import { optionalCount, isCount } from "./plural-count.js";
import { ANDROID_FORMAT, APPLE_FORMAT, countNativeArguments } from "./native-printf.js";
import {
  parse as parseIcu,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";
import { PlaceholderSyntax } from "../formats/types.js";
import { getAdvisoryPluralCategories, getPluralCategories } from "./locales.js";

export interface ExtractedPluralInfo {
  pluralType: "cardinal" | "ordinal";
  options: string[];
  otherUsesCount: boolean;
  counted: string[];
}

export interface ExtractedPlaceholders {
  /** Normalized placeholder names (sorted unique) */
  names: string[];
  /** Occurrence count per placeholder name */
  counts: Record<string, number>;
  /** Argument formatting kind (e.g. 'argument' | 'number' | 'date' | 'time' | 'plural' | 'select') */
  argTypes: Record<string, string>;
  /** ICU plural variable -> plural metadata */
  plurals: Record<string, ExtractedPluralInfo>;
  /** ICU select variable -> declared option keys */
  selects: Record<string, string[]>;
  /** Rich-text / XML-like inline tags */
  inlineTags: {
    selfClosing: string[];
    paired: string[];
  };
  /** Vue linked messages (@:key) */
  linkedMessages: string[];
  /** i18next nesting references ($t(key)) */
  i18nextNesting: string[];
  /** Vue pipe-plural branch count (1 if not pipe-plural) */
  vuePipeBranches: number;
  /** Raw unescaped '@' in vue-i18n message */
  vueRawAtError: boolean;
  /** ICU syntax error if any */
  icuError?: string;
}

export interface ValidationProblem {
  blockingRule?: BlockingRule;
  advisory?: boolean;
  code:
    | "implicit_plural_count"
    | "icu_syntax_error"
    | "placeholder_mismatch"
    | "missing_plural_category"
    | "extra_plural_category"
    | "plural_structure_mismatch"
    | "inline_tag_mismatch";
  message: string;
  details?: Record<string, unknown>;
}

const DOUBLE_MUSTACHE_RE = /\{\{\s*([a-zA-Z0-9_.-]+)(?:\s*,[^}]*)?\s*\}\}/g;
const I18NEXT_NESTING_RE = /\$t\(\s*([^)]+?)\s*\)/g;
const PERCENT_BRACE_RE = /%\{([a-zA-Z0-9_.-]+)\}/g;
const RAILS_SPRINTF_RE = /%<([a-zA-Z0-9_.-]+)>[^a-zA-Z]*[a-zA-Z]/g;
const PYTHON_NAMED_PRINTF_RE =
  /%\(([a-zA-Z0-9_.-]+)\)[#0\- +]*(?:\d+|\*)?(?:\.(?:\d+|\*))?[hlL]?[diouxXeEfFgGcrsa%]/g;
/**
 * Python positional printf conversions.
 * Carefully avoids false positives on literal percentages like "50% off" by rejecting
 * a space flag followed by an alphabetic word (like `% off`).
 */
const PYTHON_POS_PRINTF_RE =
  /(?<!%)%(?:[#0\-+]*(?:\d+)?(?:\.\d+)?[diouxXeEfFgGcrsa]| (?:\d+(?:\.\d+)?|\.\d+)?[diouxXeEfFgG](?![a-zA-Z]|['’][a-zA-Z]))/g;
const SINGLE_BRACE_RE = /(?<!\{)\{([a-zA-Z0-9_.-]+)\}(?!\})/g;
const VUE_LINKED_RE = /@(?:\.[a-zA-Z]+)?:\(?([a-zA-Z0-9_.'-]+)\)?/g;

const SELF_CLOSING_TAG_RE = /<x\b([^>]*)\/>/g;
const OPEN_GROUP_TAG_RE = /<g\b([^>]*)>/g;
const CLOSE_GROUP_TAG_RE = /<\/g>/g;

function extractTagId(attrs: string): string {
  const m = /\bid\s*=\s*["']([^"']+)["']/.exec(attrs);
  return m ? m[1] : attrs.trim();
}

export function extractInlineTags(text: string): {
  selfClosing: string[];
  paired: string[];
  balanced: boolean;
  error?: string;
} {
  const selfClosing: string[] = [];
  const paired: string[] = [];

  for (const m of text.matchAll(SELF_CLOSING_TAG_RE)) {
    selfClosing.push(extractTagId(m[1]));
  }

  const tokenRe = /<g\b([^>]*)>|<\/g>/g;
  const stack: string[] = [];
  let balanced = true;
  let error: string | undefined;

  for (const m of text.matchAll(tokenRe)) {
    if (m[0].startsWith("</g")) {
      if (stack.length === 0) {
        balanced = false;
        error = "Unexpected closing </g> tag without matching opening <g>.";
      } else {
        stack.pop();
      }
    } else {
      const id = extractTagId(m[1]);
      paired.push(id);
      stack.push(id);
    }
  }

  if (stack.length > 0) {
    balanced = false;
    error = `Unclosed <g id="${stack[stack.length - 1]}"> tag.`;
  }

  return {
    selfClosing: selfClosing.sort(),
    paired: paired.sort(),
    balanced,
    error,
  };
}

function branchContainsCount(elements: MessageFormatElement[], pluralVar: string): boolean {
  for (const el of elements) {
    if (el.type === TYPE.pound) return true;
    if (
      (el.type === TYPE.argument || el.type === TYPE.number) &&
      el.value === pluralVar
    ) {
      return true;
    }
    if (el.type === TYPE.tag && branchContainsCount(el.children, pluralVar)) return true;
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      for (const opt of Object.values(el.options)) {
        if (branchContainsCount(opt.value, pluralVar)) return true;
      }
    }
  }
  return false;
}

function walkIcuAst(
  elements: MessageFormatElement[],
  counts: Record<string, number>,
  argTypes: Record<string, string>,
  plurals: Record<string, ExtractedPluralInfo>,
  selects: Record<string, string[]>,
  richTags: string[]
): void {
  for (const el of elements) {
    switch (el.type) {
      case TYPE.argument:
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        if (!argTypes[el.value]) argTypes[el.value] = "argument";
        break;
      case TYPE.number:
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        argTypes[el.value] = "number";
        break;
      case TYPE.date:
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        argTypes[el.value] = "date";
        break;
      case TYPE.time:
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        argTypes[el.value] = "time";
        break;
      case TYPE.plural: {
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        const pluralType: "cardinal" | "ordinal" =
          el.pluralType === "ordinal" ? "ordinal" : "cardinal";
        argTypes[el.value] = pluralType === "ordinal" ? "selectordinal" : "plural";
        const otherClause = el.options["other"];
        plurals[el.value] = {
          pluralType,
          options: Object.keys(el.options).sort(),
          counted: Object.keys(el.options).filter(k => branchContainsCount(el.options[k]!.value, el.value)),
          otherUsesCount: otherClause ? branchContainsCount(otherClause.value, el.value) : false,
        };
        for (const opt of Object.values(el.options)) {
          walkIcuAst(opt.value, counts, argTypes, plurals, selects, richTags);
        }
        break;
      }
      case TYPE.select:
        counts[el.value] = (counts[el.value] ?? 0) + 1;
        argTypes[el.value] = "select";
        selects[el.value] = Object.keys(el.options).sort();
        for (const opt of Object.values(el.options)) {
          walkIcuAst(opt.value, counts, argTypes, plurals, selects, richTags);
        }
        break;
      case TYPE.tag:
        richTags.push(el.value);
        walkIcuAst(el.children, counts, argTypes, plurals, selects, richTags);
        break;
      default:
        break;
    }
  }
}

function hasVueRawAtError(text: string): boolean {
  // Remove valid vue-i18n linked syntax `@:key`, `@.mod:key`, `@('key')` and escaped `{'@'}`
  const stripped = text
    .replace(/\{['"]@['"]\}/g, "")
    .replace(/@(?:\.[a-zA-Z]+)?:\(?[a-zA-Z0-9_.'-]+\)?/g, "");
  return stripped.includes("@");
}

function splitVuePipeBranches(text: string): string[] {
  const sentinel = "\uE000VUE_ESCAPED_PIPE\uE001";
  const escaped: string[] = [];
  const masked = text.replace(/\{['"]\|['"]\}/g, (m) => {
    escaped.push(m);
    return `${sentinel}${escaped.length - 1}${sentinel}`;
  });
  if (!masked.includes("|")) return [text];
  return masked.split("|").map((part) =>
    part.replace(new RegExp(`${sentinel}(\\d+)${sentinel}`, "g"), (_, idx) => escaped[Number(idx)] ?? "")
  );
}

function countVuePipeBranches(text: string): number {
  return splitVuePipeBranches(text).length;
}

/**
 * Count {fmt}/std::format, Python str.format and .NET replacement fields.
 * Automatic fields ({} and {:spec}) are numbered from #1 in order of appearance, so a
 * translation that drops or adds one is reported. Explicit indexes ({1}) keep
 * their own number, so a translation may reorder them.
 */
function countBraceFormatFields(text: string, counts: Record<string, number>): void {
  const stripped = text.replace(/\{\{|\}\}/g, "");
  let auto = 0;
  for (const m of stripped.matchAll(/\{([^{}:!]*)(?:![rsa])?(?::[^{}]*)?\}/g)) {
    const field = m[1].trim();
    const name = field === "" ? `#${++auto}` : /^\d+$/.test(field) ? `#${Number(field) + 1}` : field;
    counts[name] = (counts[name] ?? 0) + 1;
  }
  // printf conversions left over from an older format print literally here.
  for (const m of stripped.matchAll(/(?<!%)(?:%(?:I64|ll|l|h)?[-+#0]*\d*(?:\.\d+)?[sdiuxXfc]|％[sdiuxX])/g)) {
    counts[m[0]] = (counts[m[0]] ?? 0) + 1;
  }
}

const customPatternCache = new Map<string, { name: string; re: RegExp } | null>();
/** Parse `pattern:<name>=<regex>` (or `pattern:<regex>`, named by its source). Invalid regexes are ignored. */
export function parseCustomPattern(
  syntax: string,
  prefix: "pattern:" | "forbid:" = "pattern:"
): { name: string; re: RegExp } | null {
  if (!syntax.startsWith(prefix)) return null;
  if (!customPatternCache.has(syntax)) {
    const body = syntax.slice(prefix.length);
    const named = /^([A-Za-z][\w-]*)=(.+)$/s.exec(body);
    const [name, source] = named ? [named[1], named[2]] : [body, body];
    try {
      customPatternCache.set(syntax, { name, re: new RegExp(source, "gu") });
    } catch {
      customPatternCache.set(syntax, null);
    }
  }
  return customPatternCache.get(syntax) ?? null;
}

export function extractPlaceholders(
  text: string,
  syntaxes: readonly PlaceholderSyntax[]
): ExtractedPlaceholders {
  const counts: Record<string, number> = {};
  const argTypes: Record<string, string> = {};
  const plurals: Record<string, ExtractedPluralInfo> = {};
  const selects: Record<string, string[]> = {};
  const linkedMessages: string[] = [];
  const i18nextNesting: string[] = [];
  const richTags: string[] = [];
  let icuError: string | undefined;
  let vuePipeBranches = 1;
  let vueRawAtError = false;

  const inline = extractInlineTags(text);

  const strippedForIcu = text
    .replace(SELF_CLOSING_TAG_RE, "")
    .replace(OPEN_GROUP_TAG_RE, "")
    .replace(CLOSE_GROUP_TAG_RE, "");

  if (syntaxes.includes("double-mustache")) {
    for (const m of text.matchAll(DOUBLE_MUSTACHE_RE)) {
      counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    }
    for (const m of text.matchAll(I18NEXT_NESTING_RE)) {
      i18nextNesting.push(m[1].trim());
    }
  }

  if (syntaxes.includes("percent-brace")) {
    for (const m of text.matchAll(PERCENT_BRACE_RE)) {
      counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    }
    for (const m of text.matchAll(RAILS_SPRINTF_RE)) {
      counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    }
  }

  if (syntaxes.includes("android-printf")) countNativeArguments(text, ANDROID_FORMAT, counts);
  if (syntaxes.includes("apple-printf")) countNativeArguments(text, APPLE_FORMAT, counts);

  if (syntaxes.includes("python-printf")) {
    for (const m of text.matchAll(PYTHON_NAMED_PRINTF_RE)) {
      counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    }
    let posIdx = 0;
    for (const m of text.matchAll(PYTHON_POS_PRINTF_RE)) {
      const key = `$pos_${posIdx++}_${m[0].trim()}`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }

  if (syntaxes.includes("icu")) {
    const hasDoubleMustache = DOUBLE_MUSTACHE_RE.test(strippedForIcu);
    DOUBLE_MUSTACHE_RE.lastIndex = 0;
    // Parse with ICU parser when string has braces OR rich-text tags (like <b>...</b>)
    const hasRichTag = /<[a-zA-Z][a-zA-Z0-9_-]*\b[^>]*>/.test(strippedForIcu);
    if (!hasDoubleMustache && (/[{}]/.test(strippedForIcu) || hasRichTag)) {
      try {
        const ast = parseIcu(strippedForIcu, {
          ignoreTag: false,
          requiresOtherClause: true,
        });
        walkIcuAst(ast, counts, argTypes, plurals, selects, richTags);
      } catch (err) {
        icuError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (syntaxes.includes("single-brace") && !syntaxes.includes("icu")) {
    for (const m of text.matchAll(SINGLE_BRACE_RE)) {
      counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    }
    for (const m of text.matchAll(VUE_LINKED_RE)) {
      linkedMessages.push(m[1]);
    }
    if (!syntaxes.some(s => s.endsWith("-printf"))) {
      vuePipeBranches = countVuePipeBranches(text);
      vueRawAtError = hasVueRawAtError(text);
    }
  }

  if (syntaxes.includes("brace-format")) countBraceFormatFields(text, counts);

  for (const syntax of syntaxes) {
    const custom = parseCustomPattern(syntax);
    if (!custom) continue;
    const n = [...text.matchAll(custom.re)].length;
    if (n > 0) counts[custom.name] = n;
  }

  const names = Object.keys(counts).sort();
  return {
    names,
    counts,
    argTypes,
    plurals,
    selects,
    inlineTags: {
      selfClosing: inline.selfClosing,
      paired: [...inline.paired, ...richTags].sort(),
    },
    linkedMessages: linkedMessages.sort(),
    i18nextNesting: i18nextNesting.sort(),
    vuePipeBranches,
    vueRawAtError,
    icuError,
  };
}

// A JSON catalog may accept both syntaxes. Parsing each side independently
// loses delimiter width. Never interpret nested ICU branches as interpolation.
function braceMismatch(source: string, target: string): string | undefined {
  const complex = /\{\s*[^{} ,]+\s*,\s*(?:plural|selectordinal|select)\s*,/;
  if (complex.test(source) || complex.test(target)) return;
  const tokens = /((?:\{\s*)+)([\p{L}\p{N}_.-]+)((?:\s*\})+)/gu;
  const allowed = new Map<string, Set<number>>();
  for (const [,open,name,close] of source.matchAll(tokens)) {
    const width = open.trim().length;
    if (width > 2 || width !== close.trim().length || open.trim().includes(" ")) continue;
    if (!allowed.has(name)) allowed.set(name, new Set());
    allowed.get(name)!.add(width);
  }
  for (const [,open,name,close] of target.matchAll(tokens)) {
    const widths = allowed.get(name);
    if (!widths) continue;
    const width = open.trim().length;
    if (!widths.has(width) || open.trim() !== "{".repeat(width) || close.trim() !== "}".repeat(width)) return name;
  }
}

export function suffixContext(key: string, entries: ReadonlyMap<string, {value: string}>, syntaxes: readonly PlaceholderSyntax[]) {
  if (!syntaxes.includes("double-mustache")) return {};
  const suffix = /^(.*)_(zero|one|two|few|many|other)$/.exec(key);
  if (!suffix) return {};
  const other = entries.get(suffix[1] + "_other");
  if (!other) return {};
  return {suffixCategory: suffix[2], familyCount: /\{\{\s*count\s*\}\}/.test(other.value)};
}

export interface PluralValidationContext {
  /** Enabled by default check and apply. Strict checks keep the original semantics. */
  polygoCounts?: boolean | "strict";
  suffixCategory?: string;
  familyCount?: boolean;
  sourcePlurals?: Record<string, string>;
  targetPlurals?: Record<string, string>;
  /** Framework plural model: 'icu' | 'gettext' | 'rails' | 'i18next' | 'vue' */
  pluralModel?: "icu" | "gettext" | "rails" | "i18next" | "vue";
  /** For gettext PO files: nplurals from the file's Plural-Forms header */
  gettextNplurals?: number;
}

/**
 * Validate a target translation string against its source string using framework-specific
 * placeholder and pluralization semantics.
 */
export function validateTranslationString(
  sourceText: string,
  targetText: string,
  targetLocale: string,
  syntaxes: readonly PlaceholderSyntax[],
  options?: PluralValidationContext
): ValidationProblem[] {
  const problems: ValidationProblem[] = [];

  // 1. Document inline tag balance & parity check (<x/>, <g>)
  const srcInline = extractInlineTags(sourceText);
  const tgtInline = extractInlineTags(targetText);
  if (!tgtInline.balanced) {
    problems.push({
      blockingRule: "inlineTags", code: "inline_tag_mismatch",
      message: tgtInline.error ?? "Unbalanced inline <g> tags in translation.",
    });
  }
  if (
    JSON.stringify(srcInline.selfClosing) !== JSON.stringify(tgtInline.selfClosing) ||
    JSON.stringify(srcInline.paired) !== JSON.stringify(tgtInline.paired)
  ) {
    problems.push({
      blockingRule: "inlineTags", code: "inline_tag_mismatch",
      message: `Inline tags do not match source. Expected self-closing [${srcInline.selfClosing.join(", ")}] and paired [${srcInline.paired.join(", ")}], got [${tgtInline.selfClosing.join(", ")}] and [${tgtInline.paired.join(", ")}].`,
      details: { expected: srcInline, actual: tgtInline },
    });
  }

  // React Trans uses numeric component tags which are invalid ICU tag names.
  // Some i18next messages display editable template tokens such as
  // {Event type title}. Intern only single-brace fields from the source.
  const fields = new Map<string, string>();
  if (options?.pluralModel === "i18next" || syntaxes.includes("double-mustache")) {
    for (const [field] of sourceText.matchAll(/(?<!\{)\{[\p{L}\d_-]+(?: +[\p{L}\d_-]+)+\}(?!\})/gu)) {
      let token = "wraithField" + fields.size;
      while (sourceText.includes(token) || targetText.includes(token)) token += "_";
      fields.set(field, "{" + token + "}");
    }
  }
  const normalize = (text: string) => fields.size > 0 || options?.pluralModel === "i18next"
    ? Array.from(fields).reduce((s, [field, token]) => s.replaceAll(field, token), text).replace(/<(\/?)(\d+)(?=\s*\/?>)/g, "<$1component$2")
    : text;
  const src = extractPlaceholders(normalize(sourceText), syntaxes);
  const tgt = extractPlaceholders(normalize(targetText), syntaxes);

  if (syntaxes.some(s => s === "double-mustache" || s === "single-brace" || s === "icu")) {
    const field = braceMismatch(sourceText, targetText);
    if (field) problems.push({
      blockingRule: "braces",
      code: "placeholder_mismatch",
      message: `Incorrect interpolation braces around "${field}". Match the source delimiters.`,
      details: { field },
    });
  }

  if (tgt.icuError) {
    problems.push({
      advisory: true,
      code: "icu_syntax_error",
      message: `Invalid ICU MessageFormat syntax: ${tgt.icuError}`,
    });
    return problems;
  }

  const optional = (category: string) => optionalCount(targetLocale, category, options?.polygoCounts);
  // Project-defined malformed text, e.g. an unterminated game token or a printf leftover.
  for (const syntax of syntaxes) {
    const forbidden = parseCustomPattern(syntax, "forbid:");
    if (!forbidden) continue;
    const found = [...targetText.matchAll(forbidden.re)].map(m => m[0]);
    const allowed = [...sourceText.matchAll(forbidden.re)].length;
    if (found.length > allowed) {
      problems.push({
        blockingRule: "placeholderNames",
        code: "placeholder_mismatch",
        message: `Forbidden "${forbidden.name}" text in translation: ${found.slice(0, 3).map(f => JSON.stringify(f)).join(", ")}.`,
        details: { pattern: forbidden.name, matches: found },
      });
    }
  }

  // 2. Placeholder names
  const srcSet = new Set(src.names);
  const tgtSet = new Set(tgt.names);
  const missing = src.names.filter((n) => !tgtSet.has(n) &&
    !(n === "count" && options?.suffixCategory && optional(options.suffixCategory)));
  if (options?.familyCount && options.suffixCategory && !optional(options.suffixCategory) &&
      !srcSet.has("count") && !tgtSet.has("count")) missing.push("count");
  const extra = tgt.names.filter((n) => !srcSet.has(n) &&
    !(options?.polygoCounts === true && options.familyCount && n === "count" &&
      ["zero", "one", "two"].includes(options.suffixCategory ?? "")));

  if (missing.length > 0 || extra.length > 0) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing {${missing.join("}, {")}}`);
    if (extra.length > 0) parts.push(`unexpected {${extra.join("}, {")}}`);
    problems.push({
      // Only ordinary name mismatches block. A lost non-count name still
      // blocks when the same translation also omitted a plural count.
      ...(options?.pluralModel === "vue" && (src.vuePipeBranches > 1 || tgt.vuePipeBranches > 1)
        ? { advisory: true }
        : options?.suffixCategory && !extra.length && missing.every(name => name === "count")
          ? { blockingRule: "pluralCount" as const } : { blockingRule: "placeholderNames" as const }),
      code: "placeholder_mismatch",
      message: `Placeholder mismatch: ${parts.join("; ")}.`,
      details: { missing, extra },
    });
  }

  // A language with just "other" can express a simple cardinal as
  // an interpolated number. Exact selectors and offsets carry extra meaning.
  function scalarCardinal(name: string): boolean {
    const plural = src.plurals[name];
    return plural?.pluralType === "cardinal" && tgt.argTypes[name] === "argument" &&
      !plural.options.some(option => option.startsWith("=")) && !/offset\s*:/.test(sourceText) &&
      getPluralCategories(targetLocale).length === 1;
  }

  // 3. ICU argument type parity (e.g. {amount, number, ::currency/USD} downgraded to {amount})
  for (const [argName, srcType] of Object.entries(src.argTypes)) {
    const tgtType = tgt.argTypes[argName];
    if (
      tgtType &&
      srcType !== tgtType && !scalarCardinal(argName) &&
      ["number", "date", "time", "plural", "select", "selectordinal"].includes(srcType)
    ) {
      problems.push({
        advisory: true,
        code: "placeholder_mismatch",
        message: `Placeholder "${argName}" changed ICU format type from "${srcType}" to "${tgtType}".`,
        details: { name: argName, expectedType: srcType, actualType: tgtType },
      });
    }
  }

  // 4. Placeholder occurrence counts for non-plural/select messages
  const isVueSingleBrace =
    syntaxes.includes("single-brace") &&
    !syntaxes.includes("icu") &&
    !syntaxes.some(s => s.endsWith("-printf"));
  const expanded = options?.pluralModel === "vue" && src.vuePipeBranches === 1 &&
    (tgt.vuePipeBranches === 3 || (tgt.vuePipeBranches === 6 && /^ar(?:[-_]|$)/i.test(targetLocale))) &&
    src.names.some(n => ["n","count","0"].includes(n));
  const isVuePipePlural = isVueSingleBrace && (src.vuePipeBranches >= 2 || expanded);

  for (const name of src.names) {
    if (src.plurals[name] || src.selects[name]) continue;
    if (Object.keys(src.plurals).length > 0 || Object.keys(src.selects).length > 0) continue;
    if (isVuePipePlural) continue;
    if (tgt.counts[name] !== undefined && tgt.counts[name] !== src.counts[name]) {
      problems.push({
        blockingRule: "placeholderCounts",
        code: "placeholder_mismatch",
        message: `Placeholder "${name}" appears ${tgt.counts[name]} time(s), expected ${src.counts[name]}.`,
        details: { name, expected: src.counts[name], actual: tgt.counts[name] },
      });
    }
  }

  // 5. Rich-text tags extracted via ICU parser (e.g. <b>...</b> -> <strong>...</strong>)
  if (JSON.stringify(src.inlineTags.paired) !== JSON.stringify(tgt.inlineTags.paired)) {
    if (!problems.some((p) => p.code === "inline_tag_mismatch")) {
      problems.push({
        blockingRule: "inlineTags", code: "inline_tag_mismatch",
        message: `Rich-text tags mismatch. Expected [${src.inlineTags.paired.join(", ")}], got [${tgt.inlineTags.paired.join(", ")}].`,
      });
    }
  }

  // 6. ICU plurals & selectordinal — separate cardinal vs ordinal everyday categories!
  for (const [pluralVar, srcPlural] of Object.entries(src.plurals)) {
    const tgtPlural = tgt.plurals[pluralVar];
    if (scalarCardinal(pluralVar)) continue;
    if (!tgtPlural) {
      problems.push({
        advisory: true,
        code: "missing_plural_category",
        message: `Missing ICU ${srcPlural.pluralType === "ordinal" ? "selectordinal" : "plural"} expression for variable "${pluralVar}".`,
      });
      continue;
    }

    const requiredCategories = getPluralCategories(targetLocale, srcPlural.pluralType);
    const tgtOptSet = new Set(tgtPlural.options);
    // Use the same integer domain as getPluralCategories. A single =1
    // covers German one, but cannot cover Russian 21, 31, ... .
    const uncovered = new Set<string>();
    if (tgtPlural.options.some(option => option.startsWith("=")) && !/offset\s*:/.test(targetText)) {
      try {
        const rules = new Intl.PluralRules(targetLocale.replaceAll("_", "-"), {type: srcPlural.pluralType});
        for (let n = 0; n <= 100; n++) {
          if (!tgtOptSet.has("=" + n)) uncovered.add(rules.select(n));
        }
      } catch {
        requiredCategories.forEach(category => uncovered.add(category));
      }
    } else {
      requiredCategories.forEach(category => uncovered.add(category));
    }
    const missingCats = requiredCategories.filter(cat =>
      !tgtOptSet.has(cat) && (cat === "other" || uncovered.has(cat)));
    if (missingCats.length > 0) {
      problems.push({
        blockingRule: "icuCategories",
        code: "missing_plural_category",
        message: `Locale "${targetLocale}" requires ${srcPlural.pluralType} plural categor${missingCats.length === 1 ? "y" : "ies"} [${missingCats.join(", ")}] for "${pluralVar}".`,
        details: {
          variable: pluralVar,
          pluralType: srcPlural.pluralType,
          missing: missingCats,
          required: requiredCategories,
        },
      });
    }

    if (srcPlural.pluralType === "cardinal" && srcPlural.otherUsesCount) {
      for (const variant of tgtPlural.options) {
        if (variant === "other" || optional(variant) || tgtPlural.counted.includes(variant)) continue;
        problems.push({
          code: "placeholder_mismatch",
          blockingRule: "pluralCount", message: `Plural "${pluralVar}" branch "${variant}" is missing the count.`,
          details: { variable: pluralVar, branch: variant },
        });
      }
    }
    // Check that 'other' branch retains the count (# or {var}) when the source 'other' branch displays it
    if (srcPlural.otherUsesCount && !tgtPlural.otherUsesCount) {
      problems.push({
        code: "placeholder_mismatch",
        blockingRule: "pluralCount", message: `Plural "${pluralVar}" 'other' branch dropped count placeholder (# or {${pluralVar}}).`,
        details: { variable: pluralVar, branch: "other" },
      });
    }
  }

  // 7. ICU select branches
  for (const [selectVar, srcBranches] of Object.entries(src.selects)) {
    const tgtBranches = tgt.selects[selectVar];
    if (!tgtBranches) {
      problems.push({
        code: "placeholder_mismatch",
        message: `Missing ICU select expression for variable "${selectVar}".`,
      });
      continue;
    }
    const tgtBranchSet = new Set(tgtBranches);
    const missingBranches = srcBranches.filter((b) => !tgtBranchSet.has(b));
    if (missingBranches.length > 0) {
      problems.push({
        code: "missing_plural_category",
        message: `Missing select branch(es) [${missingBranches.join(", ")}] for "${selectVar}".`,
        details: { variable: selectVar, missing: missingBranches },
      });
    }
  }

  // 8. i18next nesting ($t(key))
  if (JSON.stringify(src.i18nextNesting) !== JSON.stringify(tgt.i18nextNesting)) {
    problems.push({
      code: "placeholder_mismatch",
      message: `i18next nested key references $t(...) mismatch. Expected [${src.i18nextNesting.join(", ")}], got [${tgt.i18nextNesting.join(", ")}].`,
    });
  }

  // 9. vue-i18n linked messages, pipe plurals, and raw '@' syntax errors
  if (JSON.stringify(src.linkedMessages) !== JSON.stringify(tgt.linkedMessages)) {
    problems.push({
      advisory: true,
      code: "placeholder_mismatch",
      message: `Linked message references mismatch. Expected [${src.linkedMessages.join(", ")}], got [${tgt.linkedMessages.join(", ")}].`,
    });
  }
  if (isVueSingleBrace) {
    const requiredCount = getPluralCategories(targetLocale, "cardinal").length;
    if (src.vuePipeBranches >= 2 && tgt.vuePipeBranches < requiredCount) {
      problems.push({
        advisory: true,
        code: "missing_plural_category",
        message: `vue-i18n pipe plural collapsed from ${src.vuePipeBranches} branch(es) to ${tgt.vuePipeBranches}; locale "${targetLocale}" needs at least ${requiredCount} plural branches.`,
      });
    }
    if (!expanded && src.vuePipeBranches === 1 && tgt.vuePipeBranches > 1) {
      problems.push({
        advisory: true,
        code: "placeholder_mismatch",
        message: `Stray '|' pipe character in vue-i18n translation accidentally creates a pluralized message (escape as {'|'}).`,
      });
    }
    if (!src.vueRawAtError && tgt.vueRawAtError) {
      problems.push({
        code: "placeholder_mismatch",
        message: `Unescaped '@' in vue-i18n translation causes a linked-message compile error (escape as {'@'}).`,
      });
    }

    // N8: Validate placeholders PER pipe branch rather than summing counts across the whole message
    if (isVuePipePlural && tgt.vuePipeBranches >= 2) {
      const srcBranches = splitVuePipeBranches(sourceText).map((b) => extractPlaceholders(b, syntaxes));
      const tgtBranches = splitVuePipeBranches(targetText).map((b) => extractPlaceholders(b, syntaxes));

      const maxCountByName = new Map<string, number>();
      for (const sb of srcBranches) {
        for (const [name, cnt] of Object.entries(sb.counts)) {
          maxCountByName.set(name, Math.max(maxCountByName.get(name) ?? 0, cnt));
        }
      }
      // Placeholders present in EVERY source branch must appear in EVERY target branch
      const requiredInEveryBranch = src.names.filter((name) =>
        srcBranches.every((sb) => (sb.counts[name] ?? 0) > 0)
      );
      // Placeholders present in the general plural (last) source branch must appear in plural target branches
      const lastSrcBranch = srcBranches[srcBranches.length - 1];
      const requiredInPluralBranch = lastSrcBranch ? lastSrcBranch.names : [];

      for (let i = 0; i < tgtBranches.length; i++) {
        const tb = tgtBranches[i];
        const isLastBranch = i === tgtBranches.length - 1;
        const isPluralQuantityBranch = isLastBranch || i >= 2;

        // Reject per-branch over-repetition (e.g. `{count} {count}` when source uses `{count}` once per branch)
        for (const [name, cnt] of Object.entries(tb.counts)) {
          const maxAllowed = maxCountByName.get(name);
          if (maxAllowed !== undefined && cnt > maxAllowed) {
            problems.push({
              code: "placeholder_mismatch",
              message: `vue-i18n pipe branch #${i + 1} repeats placeholder "${name}" ${cnt} time(s), expected at most ${maxAllowed}.`,
              details: { branch: i, name, expectedMax: maxAllowed, actual: cnt },
            });
          }
        }

        const missingInBranch = new Set<string>();
        for (const name of requiredInEveryBranch) {
          if ((tb.counts[name] ?? 0) === 0) missingInBranch.add(name);
        }
        if (isPluralQuantityBranch) {
          for (const name of requiredInPluralBranch) {
            if ((tb.counts[name] ?? 0) === 0) missingInBranch.add(name);
          }
        }
        const category = tgt.vuePipeBranches === 6 ? ["zero","one","two","few","many","other"][i]
          : tgt.vuePipeBranches === 3 ? ["=0","one","other"][i]
          : tgt.vuePipeBranches === 2 ? ["one","other"][i] : undefined;
        if (category && optional(category)) {
          for (const name of ["n", "count", "0"]) {
            if (missingInBranch.delete(name) && options?.polygoCounts !== true) problems.push({
              code: "implicit_plural_count",
              message: `Vue branch #${i + 1} omits ${name}. Confirm the fixed quantity.`,
              details: { branch: i, missing: [name] },
            });
          }
        }
        if (missingInBranch.size > 0) {
          const list = [...missingInBranch].sort();
          problems.push({
            ...(options?.polygoCounts && category && list.some(n => n === "count" || n === "n" || n === "0")
              ? { blockingRule: "pluralCount" as const } : { advisory: true }),
            code: "placeholder_mismatch",
            message: `vue-i18n pipe branch #${i + 1} is missing placeholder(s) {${list.join("}, {")}}.`,
            details: { branch: i, missing: list },
          });
        }
      }
    }
  }

  // 10. Map-based plurals (Rails YAML / GNU Gettext PO)
  if (options?.sourcePlurals) {
    if (!options.targetPlurals || Object.keys(options.targetPlurals).length === 0) {
      problems.push({
        blockingRule: "mapToScalar",
        code: "missing_plural_category",
        message: `Source key is a plural map; refusing scalar string overwrite. Supply structured plural variants for "${targetLocale}".`,
      });
      return problems;
    }

    // Once any variant has been translated, an empty required slot is missing.
    const tgtKeys = Object.entries(options.targetPlurals)
      .filter(([, value]) => value.trim()).map(([key]) => key);
    const tgtKeySet = new Set(tgtKeys);

    if (options.pluralModel === "gettext" && options.gettextNplurals !== undefined) {
      // GNU Gettext: validate strictly against the PO file's declared Plural-Forms nplurals!
      const nplurals = options.gettextNplurals;
      if (tgtKeys.length < nplurals) {
        problems.push({
          blockingRule: "mapCategories",
          code: "missing_plural_category",
          message: `PO Plural-Forms declares nplurals=${nplurals}, but only ${tgtKeys.length} plural form(s) were provided.`,
          details: { nplurals, actual: tgtKeys.length },
        });
      } else if (tgtKeys.length > nplurals) {
        problems.push({
          code: "extra_plural_category",
          message: `PO Plural-Forms declares nplurals=${nplurals}, but ${tgtKeys.length} plural form(s) were provided (would fail msgfmt).`,
          details: { nplurals, actual: tgtKeys.length },
        });
      }
    } else {
      // Rails YAML / generic map-based plural: validate everyday integer cardinal categories
      const requiredCategories = getPluralCategories(targetLocale, "cardinal");
      const missingCats = requiredCategories.filter((cat) => !tgtKeySet.has(cat));
      if (missingCats.length > 0) {
        problems.push({
          blockingRule: "mapCategories",
          code: "missing_plural_category",
          message: `Locale "${targetLocale}" requires plural subkeys [${missingCats.join(", ")}].`,
          details: { missing: missingCats, required: requiredCategories },
        });
      }
    }

    // Validate per-variant placeholders against source plural variants!
    const srcOther = options.sourcePlurals.other ?? sourceText;
    const srcOtherPh = extractPlaceholders(srcOther, syntaxes);
    const byVariant = new Map(Object.entries(options.sourcePlurals).map(
      ([variant, value]) => [variant, extractPlaceholders(value, syntaxes).names]
    ));
    const allAllowedPh = new Set([...srcOtherPh.names, ...Array.from(byVariant.values()).flat()]);

    for (const [variant, variantText] of Object.entries(options.targetPlurals)) {
      const vPh = extractPlaceholders(variantText, syntaxes);
      // Unexpected/renamed placeholders are ALWAYS an error in any variant (e.g. %{cnt} instead of %{count})
      const unexpected = vPh.names.filter((n) => !allAllowedPh.has(n));
      if (unexpected.length > 0) {
        problems.push({
          code: "placeholder_mismatch",
          message: `Plural variant "${variant}" contains unexpected placeholder(s) {${unexpected.join("}, {")}}.`,
          details: { variant, unexpected },
        });
      }
      const numeric = isCount;
      const expected = new Set(byVariant.get(variant) ?? srcOtherPh.names);
      // An English "one" with no number may correspond to 1, 21, 31... in Ukrainian.
      if (!optional(variant) && getPluralCategories(targetLocale).includes(variant as Intl.LDMLPluralRule)) {
        for (const name of srcOtherPh.names) if (numeric(name)) expected.add(name);
      }
      const missing = [...expected].filter(n => !vPh.names.includes(n));
      const implicit = optional(variant) ? missing.filter(numeric) : [];
      if (implicit.length && options.polygoCounts !== true) {
        problems.push({
          code: "implicit_plural_count",
          message: `Plural variant "${variant}" omits ${implicit.join(", ")}. Confirm the wording conveys the quantity.`,
          details: { variant, missing: implicit },
        });
      }
      const missingInVariant = missing.filter(n => !implicit.includes(n));
      if (missingInVariant.length > 0) {
        problems.push({
          ...(options.polygoCounts && missingInVariant.some(numeric) && /^(zero|one|two|few|many|other)$/.test(variant)
            ? { blockingRule: "pluralCount" as const }
            : { advisory: !missingInVariant.some(numeric) || !getPluralCategories(targetLocale).includes(variant as Intl.LDMLPluralRule) }),
          code: "placeholder_mismatch",
          message: `Plural variant "${variant}" is missing placeholder(s) {${missingInVariant.join("}, {")}}.`,
          details: { variant, missing: missingInVariant },
        });
      }
    }
  }

  return problems;
}

export interface AdvisoryPluralNote {
  variable: string;
  missingAdvisory: Intl.LDMLPluralRule[];
}

/**
 * Identify CLDR cardinal plural categories that are advisory (not triggered by integers 0..100,
 * e.g. `many` for fractions in cs/lt or exact millions in fr/es/it/pt) and absent from an
 * ICU plural translation. Surfaced as `info`-level guidance in `check` and `prepare`.
 */
export function findMissingAdvisoryPluralCategories(
  sourceText: string,
  targetText: string,
  targetLocale: string,
  syntaxes: readonly PlaceholderSyntax[]
): AdvisoryPluralNote[] {
  const advisoryCats = getAdvisoryPluralCategories(targetLocale);
  if (advisoryCats.length === 0) return [];
  const src = extractPlaceholders(sourceText, syntaxes);
  const tgt = extractPlaceholders(targetText, syntaxes);
  if (tgt.icuError) return [];

  const notes: AdvisoryPluralNote[] = [];
  for (const [pluralVar, srcPlural] of Object.entries(src.plurals)) {
    if (srcPlural.pluralType !== "cardinal") continue;
    const tgtPlural = tgt.plurals[pluralVar];
    if (!tgtPlural) continue;
    const tgtOptSet = new Set(tgtPlural.options);
    const missing = advisoryCats.filter((cat) => !tgtOptSet.has(cat));
    if (missing.length > 0) {
      notes.push({ variable: pluralVar, missingAdvisory: missing });
    }
  }
  return notes;
}

// Transloco allows one message to embed another via {{group.key}}.
// Keep unresolved variables intact and bound repeated or cyclic expansion.
export function resolveReferences(library: string | null | undefined, text: string,
  entries: ReadonlyMap<string, {value: string}>, fallback?: ReadonlyMap<string, {value: string}>): string {
  if (library !== "transloco") return text;
  let remaining = 128;
  function expand(value: string, depth: number): string {
    if (!depth || remaining <= 0) return value;
    return value.replace(/\{\{\s*([\w-]+(?:\.[\w-]+)+)\s*\}\}/g, (match, key) => {
      const reference = entries.get(key) ?? fallback?.get(key);
      if (!reference || --remaining < 0 || reference.value.length > 8192) return match;
      return expand(reference.value, depth - 1);
    });
  }
  return expand(text, 8);
}
