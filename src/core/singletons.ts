// Unicode CLDR 48, https://github.com/unicode-org/cldr-json/blob/48.0.0/cldr-json/cldr-core/supplemental/plurals.json
// Regenerate with scripts/singletons.py. Exact predicates include decimal operands.
const fixed = new Map([
  ["few", new Set("cy".split(" "))],
  ["many", new Set("cy".split(" "))],
  ["one", new Set("af an ar ars asa ast az bal bem bez bg blo brx ca ce cgg chr ckb cs cv cy de dv ee el en eo es et eu fi fo fur fy ga gl gsw ha haw hu ia ie io it iu jgo jmc ka kaj kcg kk kkj kl ks ksb ksh ku kw ky lb lg lij lld mas mgo ml mn mo mr mt nah naq nb nd ne nl nn nnh no nr ny nyn om or os pap pl ps pt-PT rm ro rof rwk saq sat sc scn sd sdh se seh sk sma smi smj smn sms sn so sq ss ssy st sv sw syr ta te teo tig tk tn tr ts ug ur uz ve vec vo vun wae xh xog yi".split(" "))],
  ["two", new Set("ar ars cy ga he iu mt naq sat se sgs sma smi smj smn sms".split(" "))],
  ["zero", new Set("ar ars blo cv cy ksh kw lag".split(" "))],
]);

export function singleton(locale: string, category: string): boolean {
  if (/^=\d+$/.test(category)) return true;
  try {
    const {language,region} = new Intl.Locale(locale.replaceAll("_", "-"));
    // CLDR non-Brazilian Portuguese parent locales inherit pt-PT.
    const tag = language === "pt" && region && /^(AO|CV|GQ|GW|MO|MZ|PT|ST|TL)$/.test(region)
      ? "pt-PT" : language;
    return fixed.get(category)?.has(tag) ?? false;
  } catch { return false; }
}
