import { NodeTypes, parse, type TemplateChildNode } from "@vue/compiler-dom";
import type { HardcodedStringFinding } from "./types.js";
import { isLikelyUserFacingText, normalizeWhitespace, USER_FACING_ATTRIBUTES } from "./utils.js";

// Static HTML is also part of the UI in apps that mount into an HTML shell.
// Use HTML tokenization so a closing tag cannot consume its next sibling.
export function scanHtml(
  source: string, file: string, out: HardcodedStringFinding[],
  options: { offset?: number; component?: string; astro?: boolean } = {}
): void {
  const lines = source.split(/\r?\n/);
  const markup = options.astro
    ? source.replace(/(=\s*)?\{[^{}<>]*\}/g, (value, assignment) =>
        (assignment ? '=""' : " ") + value.replace(/[^\n]/g, ""))
    : source;
  const root = parse(markup, {
    comments: false,
    whitespace: "preserve",
    // Templates may include partial tags, framework syntax or optional end tags.
    onError: () => {},
  });
  function record(raw: string, start: number, attribute?: string) {
    // Don't treat Astro control flow around nested elements as prose.
    if (options.astro && /[{}]|=>/.test(raw)) return;
    const text = normalizeWhitespace(raw);
    if (!isLikelyUserFacingText(text)) return;
    const line = start + (raw.match(/^\s*/)?.[0].split("\n").length ?? 1) - 1;
    out.push({
      file, line: line + (options.offset ?? 0), column: 0, text, attribute,
      kind: attribute ? "attribute" : "template-text",
      component: options.component, snippet: lines[line - 1]?.trim().slice(0, 120) ?? "",
    });
  }
  function visit(node: TemplateChildNode) {
    if (node.type === NodeTypes.TEXT) record(node.content, node.loc.start.line);
    if (node.type !== NodeTypes.ELEMENT || /^(script|style|code|pre)$/i.test(node.tag)) return;
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.ATTRIBUTE || !prop.value) continue;
      if (USER_FACING_ATTRIBUTES.has(prop.name)) record(prop.value.content, prop.loc.start.line, prop.name);
    }
    node.children.forEach(visit);
  }
  root.children.forEach(visit);
}
