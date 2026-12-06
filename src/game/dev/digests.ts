/**
 * What every reference run comes to on the development machine: `won|lost step state events count` (see
 * `digest.ts`). A device that plays the game the same way gets the same lines; `tests/determinism.test.ts` keeps
 * them current, and `?selftest` in the address shows the comparison on the device itself.
 *
 * These change whenever a track or the simulation changes. Rewrite them with the numbers the failing test prints,
 * and only when the change was meant.
 */
export const DIGESTS: Record<string, string> = {
  genesis: 'won 14865 96235d3c ccf9fb2a 140',
  velocity: 'won 15248 4efabdd1 ef8156c7 166',
  overdrive: 'won 16000 1f97e1ad bc56a2f9 133',
  quantum: 'won 16674 757b65e4 d88f7e2b 137',
  apex: 'won 18264 cedb21d4 71fe1555 164',
  lab: 'won 9291 59fe748c 5abd352e 38',
};
