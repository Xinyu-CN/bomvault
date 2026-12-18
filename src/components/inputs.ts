// Preserve invalid and empty fields until the form has checked them.
export function inputNumber(value: string): number {
  const n = value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : NaN;
}

export function inputQuantity(value: string): number {
  const n = inputNumber(value);
  return Number.isInteger(n) && n >= 0 && n <= 2147483647 ? n : NaN;
}

export function optionalFee(value: string, label: string): number | undefined {
  if (!value.trim()) return undefined;
  const n = inputNumber(value);
  if (!(n >= 0)) throw new Error(`${label}必须为非负数`);
  return n;
}

export function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
