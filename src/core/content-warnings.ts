/*! Adapted from Polygo, https://github.com/Na5co/polygo/blob/f8726ab5184b49a01048a43a6337c56c442913b2/src/check/content.rs
See THIRD_PARTY_NOTICES.md.
MIT License

Copyright (c) 2026 Atanas Angelov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// A UTF-8 lead byte interpreted as Latin-1 followed by a continuation byte
// rendered as Latin-1 or Windows-1252. An accented letter alone is insufficient.
const misdecodedPair = /[ÃÂâÐÑ][\u0080-\u00BF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u;

export function contentWarnings(text: string) {
  const warnings: { code: "mojibake" | "double_escaped"; message: string }[] = [];
  if (misdecodedPair.test(text)) {
    warnings.push({ code: "mojibake", message: "Possible encoding damage. Check whether UTF-8 was read as Latin-1 or Windows-1252." });
  }
  const entity = /&amp;(?:amp|lt|gt|quot|nbsp|#(?:[0-9]+|[xX][a-fA-F0-9]+));/.exec(text);
  if (entity) {
    warnings.push({ code: "double_escaped", message: `Possible double escaping. Check whether ${entity[0]} displays as intended.` });
  }
  return warnings;
}
