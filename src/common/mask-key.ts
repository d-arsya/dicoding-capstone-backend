export function maskKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '********';
  const prefixLength = Math.min(8, Math.floor(trimmed.length / 3));
  const prefix = trimmed.slice(0, prefixLength);
  const suffix = trimmed.slice(-4);
  const maskLength = Math.max(
    4,
    trimmed.length - prefix.length - suffix.length,
  );
  return `${prefix}${'*'.repeat(maskLength)}${suffix}`;
}
