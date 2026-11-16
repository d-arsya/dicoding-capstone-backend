export function assertLocalSeedDatabase(
  databaseUrl: string,
  nodeEnv: string | undefined,
): void {
  const hostname = new URL(databaseUrl).hostname;
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (nodeEnv !== 'development' || !loopback)
    throw new Error(
      'Development seeder hanya boleh dijalankan pada database loopback',
    );
}
