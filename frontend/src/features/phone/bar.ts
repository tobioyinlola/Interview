/** The shape of the phone's tab bar, in the phone app (native/src/ui/TabBar.tsx) and here. */
export const H = 72; // the bar
export const STEP = 62; // from one circle to the next
export const DISC = 54;
/** The bar's length for `n` circles. */
export const width = (n: number) => STEP * (n - 1) + H;
const DIP = 7; // how far the edge sinks between two circles

/** The bar's outline around `n` circles: a pill that narrows a little between each pair. */
export const outline = (n: number) => {
  const last = n - 1;
  const x = (i: number) => H / 2 + STEP * i;
  const q = STEP / 4;
  let d = `M${x(0)} 0`;
  for (let i = 0; i < last; i++) {
    const [a, m, b] = [x(i), x(i) + STEP / 2, x(i + 1)];
    d += `C${a + q} 0 ${m - q} ${DIP} ${m} ${DIP}C${m + q} ${DIP} ${b - q} 0 ${b} 0`;
  }
  d += `A${H / 2} ${H / 2} 0 0 1 ${x(last)} ${H}`;
  for (let i = last; i > 0; i--) {
    const [a, m, b] = [x(i), x(i) - STEP / 2, x(i - 1)];
    const low = H - DIP;
    d += `C${a - q} ${H} ${m + q} ${low} ${m} ${low}C${m - q} ${low} ${b + q} ${H} ${b} ${H}`;
  }
  return `${d}A${H / 2} ${H / 2} 0 0 1 ${x(0)} 0Z`;
};

/** Auto-Apply's star, on a 54 by 54 disc. */
export const STAR =
  "M27 15.5c1.5 7 4.500 10 11.500 11.500c-7 1.500-10 4.500-11.500 11.500c-1.500-7-4.500-10-11.500-11.500c7-1.500 10-4.500 11.500-11.500Z";
