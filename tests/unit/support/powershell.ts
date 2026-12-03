import { spawnSync } from 'node:child_process';

/** PowerShell for script tests: Windows PowerShell on Windows, PowerShell 7 (pwsh) elsewhere. */
export const powershellExecutable = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';

/**
 * These tests run the real release and tray scripts, so they need PowerShell. CI always has it (and must run them),
 * so they only step aside on a machine without PowerShell outside CI, instead of failing for a missing program.
 */
export const powershellMissing = !process.env.CI && spawnSync(powershellExecutable, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8', timeout: 30_000 }).status !== 0;
