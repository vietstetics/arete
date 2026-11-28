// Starts the dev server (scripts/dev-server.mjs) by itself every time you log in to this computer, in
// the background with no window, so the dev link always works while the computer is on.
//
//   npm run dev:autostart        turn it on (and start it now)
//   npm run dev:autostart:off    turn it off (and stop it now)
//
// Windows only: a small script in your Startup folder. Its output goes to test-videos/dev-server.log;
// the link is in test-videos/DEV LINK.txt and in the app's Dev sheet.
import { writeFile, rm, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

if (process.platform !== 'win32') { console.log('Autostart is set up for Windows only. Run npm run dev instead.'); process.exit(1); }
const root = resolve('.');
const startup = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const file = join(startup, 'Arete dev server.vbs');
const port = +process.env.PORT || 8787;
const q = (s) => s.replace(/"/g, '""');

// Whatever is listening on the dev server's port (to stop it, or to restart it with fresh code).
function stopRunning() {
  spawnSync('powershell', ['-NoProfile', '-Command',
    `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"; if ($p.CommandLine -like '*dev-server.mjs*') { Stop-Process -Id $p.ProcessId -Force } }`], { stdio: 'ignore' });
}

if (process.argv[2] === 'remove') {
  await rm(file, { force: true });
  stopRunning();
  console.log('Autostart off. The dev server is stopped; npm run dev starts it by hand.');
} else {
  await mkdir(join(root, 'test-videos'), { recursive: true });
  const cmd = `cmd /c cd /d "${root}" && "${process.execPath}" scripts\\dev-server.mjs >> test-videos\\dev-server.log 2>&1`;
  await writeFile(file, `' Arete dev server: started at login by scripts/dev-autostart.mjs (npm run dev:autostart:off removes it)\r\nCreateObject("WScript.Shell").Run "${q(cmd)}", 0, False\r\n`);
  stopRunning();
  spawnSync('wscript', [file], { stdio: 'ignore' });
  console.log(`Autostart on: the dev server now starts by itself when you log in, and is running now.\nThe link is in test-videos/DEV LINK.txt and in the app's Dev sheet.`);
}
