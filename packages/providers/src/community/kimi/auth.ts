/**
 * Whether Kimi can run: API key in env or `kimi login` session on disk.
 * Dynamic-imports the SDK so callers (e.g. CLI doctor) need not depend on it.
 */
export async function probeKimiAuthenticated(
  env: NodeJS.ProcessEnv,
  shareDir?: string
): Promise<boolean> {
  const apiKey = (env.KIMI_API_KEY ?? '').trim() || (env.MOONSHOT_API_KEY ?? '').trim();
  if (apiKey) return true;

  const { isLoggedIn } = await import('@moonshot-ai/kimi-agent-sdk');
  return isLoggedIn(shareDir);
}

/**
 * Fail fast when Kimi has no credentials before spawning the CLI subprocess.
 */
export function assertKimiAuthenticated(
  isLoggedIn: (shareDir?: string) => boolean,
  shareDir: string | undefined,
  mergedEnv: Record<string, string>
): void {
  const apiKey =
    mergedEnv.KIMI_API_KEY?.trim() ||
    process.env.KIMI_API_KEY?.trim() ||
    mergedEnv.MOONSHOT_API_KEY?.trim() ||
    process.env.MOONSHOT_API_KEY?.trim();

  if (apiKey) return;

  if (isLoggedIn(shareDir)) return;

  throw new Error(
    'Kimi is not authenticated. Run `kimi login` (writes ~/.kimi/config.toml), or set KIMI_API_KEY ' +
      'in the environment / codebase env vars. See https://moonshotai.github.io/kimi-cli/en/guides/getting-started.html'
  );
}
