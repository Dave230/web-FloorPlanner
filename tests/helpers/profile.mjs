// Browser profiles for the tests. On Windows, Edge gives its cache folders (Default\Cache, Default\Network) to a
// sandbox account that the user cannot read. Puppeteer and Playwright delete a temporary profile with fs.rm and
// retries, which then never finishes: closing the browser hangs and the test process never exits. So the tests
// create the profile themselves and remove it here. The owner may still change the permissions, so on Windows the
// helper grants itself access first and then deletes the folder.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createProfile(prefix = 'floorplanner-e2e-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeProfile(dir) {
  if (process.platform === 'win32') {
    const user = process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' + os.userInfo().username : os.userInfo().username;
    try { execFileSync('icacls', [dir, '/grant', user + ':(OI)(CI)F', '/T', '/C', '/Q'], { stdio: 'ignore', timeout: 30000 }); }
    catch { /* best effort: the folder stays in the temp directory */ }
  }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}
