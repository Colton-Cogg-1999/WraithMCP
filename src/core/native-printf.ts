// Keep %% in the token stream so %%s stays literal and %%%s has one argument.
// A blank flag would also match ordinary prose such as "20% off".
export const ANDROID_FORMAT = /%%|%(?:([1-9]\d*)\$)?([-#+0,(<]*\d*(?:\.\d+)?(?:[tT][a-zA-Z]|[bBhHsScCdoxXeEfgGaA]))/g;
export const APPLE_FORMAT = /%%|%(?:([1-9]\d*)\$)?(#@[\w.-]+@|[-#+0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|ll|[hlqztjL])?[@diuoxXDOUeEfFgGaAcCsSp])/g;

export function countNativeArguments(text: string, pattern: RegExp, counts: Record<string, number>): void {
  let implicitIndex = 0;
  let previousIndex = 0;
  for (const [raw, index, conversion] of text.matchAll(pattern)) {
    if (raw === "%%") continue;
    // Java Formatter uses < to refer back to the preceding argument.
    const reuse = conversion.includes("<");
    const position = reuse ? previousIndex : index ? Number(index) : ++implicitIndex;
    previousIndex = position;
    // Explicit positions let translations reorder arguments without changing their types.
    const key = "%" + position + "$" + conversion.replace("<", "");
    counts[key] = (counts[key] ?? 0) + 1;
  }
}
