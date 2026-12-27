/** All money is integer paise. Never use floats for currency. */
export type Paise = number;

export const rupeesToPaise = (rupees: number): Paise => {
  if (!Number.isFinite(rupees)) throw new RangeError("amount must be finite");
  return Math.round(rupees * 100);
};

export const formatINR = (paise: Paise): string => {
  const neg = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = rupees.toString().replace(/\B(?=(\d{2})*\d{3}(?!\d))/g, ",");
  return `${neg}₹${grouped}${rem ? "." + rem.toString().padStart(2, "0") : ""}`;
};

export const ceilDiv = (a: number, b: number): number => {
  if (b <= 0) throw new RangeError("divisor must be positive");
  return Math.ceil(a / b);
};

/** Split `total` across `n` people so the parts sum exactly to `total`. */
export const splitEvenly = (total: Paise, n: number): Paise[] => {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError("n must be a positive integer");
  const base = Math.floor(total / n);
  const extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
};

/** Percentage of an integer amount, rounded half-up, staying in integers. */
export const pct = (amount: Paise, percent: number): Paise => Math.floor((amount * percent * 100 + 5000) / 10000);

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
