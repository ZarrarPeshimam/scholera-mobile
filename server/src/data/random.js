// Small seeded PRNG so the fake data is identical on every run and every machine.
// (Math.random() would give different students each time the server restarts.)

// mulberry32: tiny, fast, good enough for fake data. Returns floats in [0, 1).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRandom(seed) {
  const next = mulberry32(seed);

  return {
    next,
    chance: (probability) => next() < probability,
    pick: (items) => items[Math.floor(next() * items.length)],
    // Box-Muller transform: normally distributed value.
    normal(mean = 0, sd = 1) {
      const u1 = next() || 1e-12;
      const u2 = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
    // Pick an option from [{ weight, ... }, ...] proportionally to its weight.
    weighted(options) {
      const total = options.reduce((sum, o) => sum + o.weight, 0);
      let roll = next() * total;
      for (const option of options) {
        roll -= option.weight;
        if (roll < 0) return option;
      }
      return options[options.length - 1];
    },
  };
}
