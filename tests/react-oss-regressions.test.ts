import { expect, it } from "vitest";
import { scanJsTsFile } from "../src/adapters/react.js";

function findings(code: string) {
  const result = scanJsTsFile("sample.tsx", "sample.tsx", code);
  expect(result.parseFailures).toEqual([]);
  return result.concatenations.map(item => item.line);
}

it("distinguishes a reducer exception from the visible count and inline error", () => {
  expect(findings([
    'throw Error(`Unsupported event: ${event.type}`);',
    'throw Error("Unknown command " + command);',
    'const view = <span>{`${n} items remaining`}</span>;',
    'const message = <p>{`Unknown event: ${event.type}`}</p>;',
  ].join("\n"))).toEqual([3, 4]);
});

it("distinguishes an authorization header from visible token messages", () => {
  expect(findings([
    'request.set("Authorization", `Token ${key}`);',
    'headers.set("authorization", `Bearer ${key}`);',
    'const view = <p>{`Token ${label}`}</p>;',
    'alert(`Token ${key} has expired`);',
    'request.set("label", `Token ${label}`);',
  ].join("\n"))).toEqual([3, 4, 5]);
});

it("keeps accessible copy while excluding selectors, styles and authorization assignments", () => {
  const code = [
    'node.className = `banner wide ${layout}`;',
    'image.style.transform = `scale(${scale}) translate(${delta})`;',
    'headers["Authorization"] = `Token ${id}`;',
    'document.querySelector(`input[name="${id}"], select[name="${id}"]`);',
    'node.setAttribute("aria-label", alt ? `Zoom in ${alt}` : "View image");',
    'node.textContent = `Showing message ${id}`;',
  ].join("\n");
  expect(findings(code)).toEqual([5, 6]);
  expect(scanJsTsFile("a.ts", "a.ts", code).hardcodedStrings.map(i => i.text)).toEqual(["View image"]);
});
