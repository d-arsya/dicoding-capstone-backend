export function roundHalfUp(base: bigint, rateBps: bigint): bigint {
  return (base * rateBps + 5000n) / 10000n;
}
