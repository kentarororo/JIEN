/**
 * Read a typed decimal such as a load, an RPE or a body weight. Phone keypads set to a
 * comma-decimal locale give "102,5" or "78,6", so a lone comma is a decimal point
 * (issues 107 and 264). "1,500" is left unread, as with food portions, because it could
 * mean 1.5 or 1500. Returns NaN for anything that is not a plain non-negative number.
 */
export function readTypedDecimal(text: string): number {
  let clean = text.trim();
  if (!clean) return Number.NaN;
  const comma = /^(\d*),(\d+)$/.exec(clean);
  if (comma) {
    const [, whole, decimals] = comma;
    if (decimals!.length === 3 && whole !== '' && Number(whole) !== 0) return Number.NaN;
    clean = `${whole || '0'}.${decimals}`;
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return Number.NaN;
  return Number(clean);
}
