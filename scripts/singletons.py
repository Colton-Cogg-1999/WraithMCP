"""Generate using python3 scripts/singletons.py plurals.json >src/core/singletons.ts"""
import json,sys,re,collections
data=json.load(open(sys.argv[1]))['supplemental']
assert data['version']['_cldrVersion']=='48'
groups=collections.defaultdict(list)
for locale,rules in data['plurals-type-cardinal'].items():
 for key,rule in rules.items():
  # In CLDR 48 these are the complete singleton cardinal predicates.
  if re.fullmatch(r'n = \d+|i = \d+ and v = 0',rule.split('@')[0].strip()):
   groups[key.split('-')[-1]].append(locale)
print("""// Unicode CLDR 48, https://github.com/unicode-org/cldr-json/blob/48.0.0/cldr-json/cldr-core/supplemental/plurals.json
// Regenerate with scripts/singletons.py. Exact predicates include decimal operands.
const fixed = new Map([""")
for k,v in sorted(groups.items()):print(f'  ["{k}", new Set("{" ".join(v)}".split(" "))],')
print("""]);

export function singleton(locale: string, category: string): boolean {
  if (/^=\\d+$/.test(category)) return true;
  try {
    const {language,region} = new Intl.Locale(locale.replaceAll("_", "-"));
    // CLDR non-Brazilian Portuguese parent locales inherit pt-PT.
    const tag = language === "pt" && region && /^(AO|CV|GQ|GW|MO|MZ|PT|ST|TL)$/.test(region)
      ? "pt-PT" : language;
    return fixed.get(category)?.has(tag) ?? false;
  } catch { return false; }
}""")
