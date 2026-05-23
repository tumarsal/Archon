import { execFile } from 'node:child_process';
import { existsSync as _existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { createLogger } from '@archon/paths';

const execFileAsync = promisify(execFile);

/** Wrapper for existsSync — enables spyOn in tests. */
export function fileExists(path: string): boolean {
  return _existsSync(path);
}

let cachedLog: ReturnType<typeof createLogger> | undefined;
function getLog(): ReturnType<typeof createLogger> {
  if (!cachedLog) cachedLog = createLogger('provider.kimi.binary');
  return cachedLog;
}

function getAutodetectPaths(): string[] {
  const paths: string[] = [];
  paths.push(join(homedir(), '.local', 'bin', 'kimi'));

  if (process.platform === 'darwin' && process.arch === 'arm64') {
    paths.push('/opt/homebrew/bin/kimi');
  }

  paths.push('/usr/local/bin/kimi');

  if (process.platform === 'win32') {
    const appData = process.env.APPDATA;
    if (appData) paths.push(join(appData, 'npm', 'kimi.cmd'));
    paths.push(join(homedir(), '.npm-global', 'kimi.cmd'));
  }

  return paths;
}

async function canSpawnVersion(executable: string): Promise<boolean> {
  try {
    await execFileAsync(executable, ['--version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve path to the Kimi Code CLI binary.
 *
 * Order: KIMI_BIN_PATH → assistants.kimi.executable → ~/.local/bin/kimi →
 * common install paths → `kimi` on PATH (spawn probe).
 */
export async function resolveKimiExecutablePath(
  configExecutable?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const envPath = env.KIMI_BIN_PATH?.trim();
  if (envPath) {
    if (!fileExists(envPath)) {
      throw new Error(`KIMI_BIN_PATH is set to "${envPath}" but the file does not exist.`);
    }
    getLog().info({ binaryPath: envPath, source: 'env' }, 'kimi.binary_resolved');
    return envPath;
  }

  if (configExecutable?.trim()) {
    const path = configExecutable.trim();
    if (!fileExists(path)) {
      throw new Error(
        `assistants.kimi.executable is set to "${path}" but the file does not exist.`
      );
    }
    getLog().info({ binaryPath: path, source: 'config' }, 'kimi.binary_resolved');
    return path;
  }

  for (const probePath of getAutodetectPaths()) {
    if (fileExists(probePath)) {
      getLog().info({ binaryPath: probePath, source: 'autodetect' }, 'kimi.binary_resolved');
      return probePath;
    }
  }

  if (await canSpawnVersion('kimi')) {
    getLog().info({ binaryPath: 'kimi', source: 'path' }, 'kimi.binary_resolved');
    return 'kimi';
  }

  throw new Error(
    'Kimi CLI binary not found.\n\n' +
      'Install Kimi Code CLI (https://moonshotai.github.io/kimi-cli/) and authenticate:\n' +
      '  kimi login\n\n' +
      'Then either:\n' +
      '  - Add ~/.local/bin to PATH, or\n' +
      '  - Set KIMI_BIN_PATH=/path/to/kimi, or\n' +
      '  - Set assistants.kimi.executable in ~/.archon/config.yaml'
  );
}
