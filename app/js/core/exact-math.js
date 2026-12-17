// Maths that gives the same answer, to the last bit, in every browser (docs/replay-check-plan.md).
// JavaScript only promises exact results for + - * / and Math.sqrt (plus rounding, abs, min, max);
// Math.hypot, atan2, sin, cos, exp, log and ** may differ in the last digit between Chrome, Firefox
// and Safari. Game logic uses these instead, so a daily dungeon is the same for everyone and the
// server's replay of a run matches what the player saw. Rendering and UI may use Math freely.
// Each is built only from + - * / and Math.sqrt, in a fixed order.

const PI = Math.PI; // a number literal: the same everywhere
const TWO_PI = 2 * PI;
const LN2 = 0.6931471805599453;

export function hypot(x, y) {
  return Math.sqrt(x * x + y * y);
}

// atan for |z| <= tan(pi/8), as a power series.
function atanSeries(z) {
  const z2 = z * z;
  let term = z;
  let sum = z;
  for (let k = 1; k < 30; k++) {
    term *= -z2;
    sum += term / (2 * k + 1);
  }
  return sum;
}

export function atan(z) {
  // Halve the angle twice: atan(z) = 2 atan(z / (1 + sqrt(1 + z^2))).
  let t = z / (1 + Math.sqrt(1 + z * z));
  t = t / (1 + Math.sqrt(1 + t * t));
  return 4 * atanSeries(t);
}

// Same quadrants as Math.atan2: the result is in (-pi, pi].
export function atan2(y, x) {
  if (x > 0) return atan(y / x);
  if (x < 0) return y > 0 || Object.is(y, 0) ? atan(y / x) + PI : atan(y / x) - PI; // -0 goes to -pi, as in Math.atan2
  if (y > 0) return PI / 2;
  if (y < 0) return -PI / 2;
  return 0;
}

// sin and cos: bring the angle into [-pi, pi], then a power series.
function reduce(a) {
  return a - TWO_PI * Math.round(a / TWO_PI);
}
export function sin(a) {
  const x = reduce(a);
  const x2 = x * x;
  let term = x;
  let sum = x;
  for (let k = 1; k < 25; k++) {
    term *= -x2 / ((2 * k) * (2 * k + 1));
    sum += term;
  }
  return sum;
}
export function cos(a) {
  const x = reduce(a);
  const x2 = x * x;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < 25; k++) {
    term *= -x2 / ((2 * k - 1) * (2 * k));
    sum += term;
  }
  return sum;
}

// Natural log of x > 0: x = m * 2^k with m in [1, 2), then ln m = 2 atanh((m - 1) / (m + 1)).
function ln(x) {
  let m = x;
  let k = 0;
  while (m >= 2) { m /= 2; k++; }
  while (m < 1) { m *= 2; k--; }
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let term = s;
  let sum = s;
  for (let n = 1; n < 40; n++) {
    term *= s2;
    sum += term / (2 * n + 1);
  }
  return 2 * sum + k * LN2;
}

// e^x: x = k ln2 + r with |r| <= ln2 / 2, then a power series times 2^k.
function exp(x) {
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let term = 1;
  let sum = 1;
  for (let n = 1; n < 30; n++) {
    term *= r / n;
    sum += term;
  }
  let scale = 1;
  for (let i = 0; i < Math.abs(k); i++) scale *= 2;
  return k >= 0 ? sum * scale : sum / scale;
}

// base ** power, for base >= 0 (light falloff and the like).
export function pow(base, power) {
  if (Number.isInteger(power) && power >= 0) {
    let out = 1;
    for (let i = 0; i < power; i++) out *= base;
    return out;
  }
  if (base === 0) return power > 0 ? 0 : power === 0 ? 1 : Infinity;
  return exp(power * ln(base));
}
