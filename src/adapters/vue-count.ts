import type { NodePath } from "@babel/traverse";
import * as t from "@babel/types";

export interface CountCall {
  prefix: string;
  exact: boolean;
  aliases: string[];
}

function member(node: t.Node | undefined, name: string) {
  if (!t.isObjectExpression(node)) return;
  const property = node.properties.find(p => t.isObjectProperty(p) && !p.computed && t.isIdentifier(p.key, {name}));
  if (t.isObjectProperty(property)) return property.value;
}

// Require the formatter and translator to come from the same useI18n call.
export function countCall(p: NodePath<t.CallExpression>): CountCall | undefined {
  const {callee, arguments: [key, count, options]} = p.node;
  if (!t.isIdentifier(callee)) return;
  const binding = p.scope.getBinding(callee.name);
  const declaration = binding?.path.node;
  if (!t.isVariableDeclarator(declaration) || !t.isObjectPattern(declaration.id) ||
      !t.isCallExpression(declaration.init) || !t.isIdentifier(declaration.init.callee, {name:"useI18n"})) return;
  const {properties} = declaration.id;
  const method = (name: string) => {
    const prop = properties.find(x => t.isObjectProperty(x) && t.isIdentifier(x.key, {name}));
    return t.isObjectProperty(prop) && t.isIdentifier(prop.value) ? prop.value.name : undefined;
  };
  if (method("t") !== callee.name) return;
  const prefix = t.isStringLiteral(key) ? key.value :
    t.isTemplateLiteral(key) ? key.quasis[0].value.cooked : undefined;
  if (!prefix) return;
  const call: CountCall = {prefix,exact:t.isStringLiteral(key),aliases:[]};
  const named = member(options, "named");
  if (!t.isObjectExpression(named) || !t.isIdentifier(count)) return call;
  for (const prop of named.properties) {
    if (!t.isObjectProperty(prop) || prop.computed || !t.isIdentifier(prop.key) ||
        !t.isCallExpression(prop.value)) continue;
    const fn = prop.value.callee;
    if (t.isIdentifier(fn) && fn.name === method("n") &&
        p.scope.getBinding(fn.name)?.path.node === declaration &&
        t.isIdentifier(prop.value.arguments[0], {name: count.name})) call.aliases.push(prop.key.name);
  }
  return call;
}

export function resolveCount(calls: CountCall[] | undefined, key: string, source: string, target: string) {
  if (!calls?.length || !source.includes("{n}")) return target;
  const matched = calls.filter(c => c.exact ? c.prefix === key : key.startsWith(c.prefix));
  return target.replace(/\{([\w]+)\}/g, (token, name) =>
    matched.length && !source.includes(token) && matched.every(c => c.aliases.includes(name)) ? "{n}" : token);
}
