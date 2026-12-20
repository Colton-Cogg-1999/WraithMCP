import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { walkFiles, readSourceFile } from "../adapters/utils.js";
import { defaultPlaywrightLoader, SYSTEM_CHROMIUM_PATHS } from "./layout.js";
import { decodeZeroWidthKeyIds } from "./pseudo.js";
import { resolveConfinedPath } from "./security.js";

interface Capture { route: string; texts: string[]; screenshot?: string; error?: string }
interface Leftover { text: string; count: number; file?: string; line?: number }
const normalize = (s: string) => s.replace(/\s+/gu, " ").trim();
const marked = /(?:\[|「)\u2064[\u200B\u2060\u2062\u2063]+\u2064[^\]」]*[\]」]/gu;

export function analyzeVisible(rootDir: string, captures: Capture[]) {
  const pages = captures.map(({ texts, ...page }) => {
    let traced = 0;
    const items = new Map<string, Leftover>();
    // Inline links and emphasized spans split one traced sentence across DOM nodes.
    const unmarked = texts.join("\0").replace(marked, segment => {
      if (!decodeZeroWidthKeyIds(segment).length) return segment;
      traced++;
      return " ";
    });
    for (const raw of unmarked.split("\0")) {
      const text = normalize(raw);
      if (!/\p{L}/u.test(text)) continue;
      const item = items.get(text) ?? { text, count: 0 };
      item.count++;
      items.set(text, item);
    }
    return { ...page, traced, findings: [...items.values()] };
  });
  const candidates = pages.flatMap(p => p.findings);
  if (candidates.length) {
    const files = walkFiles(rootDir, ["."],
      ["node_modules",".git",".wraith",".nuxt",".next","dist","build","coverage",".svelte-kit",".output"],
      new Set([".js",".jsx",".ts",".tsx",".vue",".svelte",".astro",".html",".md",".mdx",".json"]));
    // Prefer a complete literal in source to incidental substrings and catalogs.
    const best = new Map<string, { score: number; file: string; line: number }>();
    const unique = new Set(candidates.map(c => c.text));
    for (const filename of files) {
      const file = path.relative(rootDir, filename).replaceAll("\\","/");
      if (/(?:^|\/)(?:locales|messages|translations|tests?)\/|(?:lock|package)\.json$|(?:^|\/)README\.md$/i.test(file)) continue;
      if (fs.statSync(filename).size > 2_000_000) continue;
      const source = readSourceFile(filename);
      for (const text of unique) {
        if (best.get(text)?.score === 4) continue;
        for (let i = source.indexOf(text); i !== -1; i = source.indexOf(text, i + text.length)) {
          const before = source[i-1] ?? "";
          const after = source[i+text.length] ?? "";
          const dom = before === ">" && after === "<";
          const quoted = /['"`]/.test(before) && before === after;
          if (!dom && !quoted && (text.length < 4 || !text.includes(" ") && !/\.mdx?$/.test(file))) continue;
          const score = dom ? 4 : quoted ? 3 : 1;
          if (score <= (best.get(text)?.score ?? 0)) continue;
          best.set(text, {score, file, line:source.slice(0,i).split("\n").length});
          if (dom) break;
        }
      }
    }
    for (const item of candidates) {
      const match = best.get(item.text);
      if (match) { item.file = match.file; item.line = match.line; }
    }
  }
  const incomplete = !pages.length || pages.some(p => p.error || !p.traced);
  return { outcome: incomplete ? "INCONCLUSIVE" : candidates.length ? "FAIL" : "PASS", pages };
}

// Run inside Chromium. Read rendered text nodes separately so a translated sibling
// cannot mask literal copy. Never collect the contents of user-entered fields.
export const visibleScript = `(() => {
  const texts = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const el = node.nodeType === 3 ? node.parentElement : node;
    if (!el || el.closest('script,style,noscript,template,option')) continue;
    if (!el.checkVisibility({visibilityProperty:true,opacityProperty:true})) continue;
    if (node.nodeType === 3) {
      if (!node.textContent.trim() || el.closest("textarea")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(r => r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < innerWidth)) texts.push(node.textContent);
    } else if (el.matches('input,textarea') && !el.value && el.placeholder) texts.push(el.placeholder);
    else if (el.matches('input[type=submit], input[type=button], input[type=reset]')) texts.push(el.value);
    else if (el.matches('select')) for (const option of el.selectedOptions) texts.push(option.label);
  }
  return texts;
})()`;

// Trigger lazy sections in a bounded sweep. Infinite feeds must not be certified.
export const revealScript = `(async () => {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const height = () => document.scrollingElement.scrollHeight;
  const step = Math.max(1, Math.floor(innerHeight * 0.8));
  for (let i = 1; i <= 40 && scrollY + innerHeight < height() - 1; i++) {
    scrollTo({top:i*step, behavior:'instant'});
    await delay(100);
  }
  const complete = scrollY + innerHeight >= height() - 1;
  scrollTo({top:0,behavior:'instant'});
  await delay(850);
  return complete;
})()`;

export async function findLeftovers(opts: {rootDir:string;url:string;routes:string[];localeParam?:string;locale?:string}) {
  const base = new URL(opts.url);
  if (!["http:","https:"].includes(base.protocol) || !["localhost","127.0.0.1","[::1]"].includes(base.hostname) ||
      base.username || base.password) throw new Error("Use a loopback URL for the running app.");
  const urls = opts.routes.map(route => {
    const target = new URL(route, base);
    if (target.origin !== base.origin || target.username || target.password) throw new Error("Use same-origin routes.");
    target.searchParams.set(opts.localeParam ?? "locale", opts.locale ?? "en-x-pseudo");
    return target;
  });
  const captures: Capture[] = [];
  let browser;
  try {
    let pw;
    try { pw = createRequire(path.resolve(opts.rootDir, "package.json"))("playwright"); }
    catch { pw = await defaultPlaywrightLoader(); }
    if (!pw?.chromium) throw new Error("Install Playwright and Chromium to render the app.");
    const executablePath = fs.existsSync(pw.chromium.executablePath()) ? undefined : SYSTEM_CHROMIUM_PATHS.find(p => fs.existsSync(p));
    browser = await pw.chromium.launch({ headless:true, executablePath });
    const dir = resolveConfinedPath(opts.rootDir, ".wraith/leftovers", { label:"leftover screenshots" });
    fs.mkdirSync(dir,{recursive:true});
    const run = fs.mkdtempSync(path.join(dir,"run-"));
    for (const [i,url] of urls.entries()) {
      const capture: Capture = {route:opts.routes[i],texts:[]};
      captures.push(capture);
      const page = await browser.newPage({ viewport:{width:1280,height:900}, serviceWorkers:"block" });
      try {
        await page.route("**/*", (request: any) => {
          const dest = new URL(request.request().url());
          return dest.origin === base.origin ? request.continue() : request.abort();
        });
        const response = await page.goto(url.href,{waitUntil:"load",timeout:20000});
        await page.waitForFunction("document.body && document.body.innerHTML.includes('\\u2064')", null, {timeout:3000}).catch(()=>{});
        if (!await page.evaluate(revealScript)) capture.error = "Page exceeded the scroll limit.";
        capture.texts = await page.evaluate(visibleScript);
        const shot = path.join(run, (i+1)+".png");
        await page.screenshot({path:shot,fullPage:true,animations:"disabled",timeout:10000});
        capture.screenshot = path.relative(opts.rootDir,shot);
        if (!response?.ok() || new URL(page.url()).pathname !== url.pathname)
          capture.error = "Unexpected HTTP status or redirect: " + response?.status();
        else if (!capture.texts.some(t => decodeZeroWidthKeyIds(t).length))
          capture.error = "No visible Wraith markers. Check the pseudo catalog and locale selector.";
      } catch (e) { capture.error = String(e); }
      finally { await page.close(); }
    }
  } catch (e) {
    captures.push({route:opts.url,texts:[],error:String(e)});
  } finally { await browser?.close(); }
  return analyzeVisible(opts.rootDir, captures);
}
