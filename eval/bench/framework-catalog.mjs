import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";

// Use a fresh, disposable source catalog. Never write to an upstream project.
function fixture(framework) {
  switch (framework) {
    case "android":
      return ["app/src/main/res/values/strings.xml", '<resources><string name="hello">Hello %1$s</string></resources>', "%1$s"];
    case "flutter":
      return ["lib/l10n/app_en.arb", '{"@@locale":"en","hello":"Hello {name}"}', "{name}"];
    case "ios":
      return ["Localizable.xcstrings", JSON.stringify({
        sourceLanguage: "en", version: "1.0", strings: { hello: {
          localizations: { en: { stringUnit: { state: "translated", value: "Hello %@" } } },
        } },
      }), "%@"];
    case "rails":
      return ["config/locales/en.yml", 'en:\n  hello: "Hello %{name}"\n', "%{name}"];
    case "django":
      return ["locale/en/LC_MESSAGES/django.po", 'msgid "Hello %(name)s"\nmsgstr ""\n', "%(name)s"];
    default: {
      const param = ["angular", "electron", "react", "astro"].includes(framework) ? "{{name}}" : "{name}";
      return ["locales/en.json", JSON.stringify({ hello: "Hello " + param }), param];
    }
  }
}

export function checkCatalog(api, framework, project) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "wraith-field-"));
  try {
    const [file, source, param] = fixture(framework);
    for (const manifest of ["package.json", "pubspec.yaml", "pyproject.toml", "manage.py", "config/application.rb"]) {
      const original = path.join(project, manifest);
      if (!fs.lstatSync(original, { throwIfNoEntry: false })?.isFile()) continue;
      const target = path.join(rootDir, manifest);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(original, target);
    }
    const src = path.join(rootDir, file);
    fs.mkdirSync(path.dirname(src), { recursive: true });
    fs.writeFileSync(src, source);
    api.initProject({ rootDir, framework, sourceLocale: "en", targetLocales: ["de"], writeAgentRule: false,
      ...(file.endsWith(".json") ? { localesPath: "locales" } : {}) });
    const args = { rootDir, targetLocale: "de" };
    const batch = api.prepareBatch(args);
    assert.equal(batch.items.length, 1, framework + " preparation");
    const apply = value => api.applyTranslations({ ...args, translations: [{ key: batch.items[0].key, value }] });
    const good = apply("Hallo " + param);
    assert.equal(good.appliedCount, 1, JSON.stringify(good.errors));
    const target = path.resolve(rootDir, good.filesWritten[0]);
    assert.ok(target.startsWith(rootDir + path.sep));
    const before = fs.readFileSync(target);
    assert.ok(before.includes("Hallo"));
    const bad = apply("Hallo");
    assert.equal(bad.errors[0]?.code, "placeholder_mismatch", framework + " rejected placeholder loss");
    assert.equal(bad.filesWritten.length, 0);
    assert.deepEqual(fs.readFileSync(target), before);
    const result = api.runCheck({ rootDir, scope: "translations" });
    assert.equal(result.outcome, "PASS", JSON.stringify(result.countsByCode));

    // A manual catalog edit bypasses apply. CI must still catch the damage.
    const broken = before.toString().replace("Hallo " + param, "Hallo");
    assert.notEqual(broken, before.toString());
    fs.writeFileSync(target, broken);
    const checked = api.runCheck({ rootDir, scope: "translations" });
    assert.equal(checked.outcome, "FAIL");
    assert.ok(checked.countsByCode.placeholder_mismatch);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
}
