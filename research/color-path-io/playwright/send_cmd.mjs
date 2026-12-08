import fs from 'fs';
import path from 'path';

const session = process.argv[2];
const payloadArg = process.argv[3];
const timeoutMs = Number(process.argv[4] || 60000);

if (!session || !payloadArg) {
  console.error('Usage: node send_cmd.mjs <session> <json-or-@file> [timeoutMs]');
  process.exit(1);
}

const ipcDir = path.resolve(process.cwd(), 'research', 'color-path-io', 'playwright', 'ipc', session);
const cmdFile = path.join(ipcDir, 'cmd.json');
const resFile = path.join(ipcDir, 'res.json');
const readyFile = path.join(ipcDir, 'ready.json');

const payloadStr = payloadArg.startsWith('@')
  ? fs.readFileSync(payloadArg.slice(1), 'utf8')
  : payloadArg;

const cmd = JSON.parse(payloadStr);
cmd.id = cmd.id || `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

const start = Date.now();
while (!fs.existsSync(readyFile)) {
  if (Date.now() - start > timeoutMs) {
    console.error('Timed out waiting for session ready:', readyFile);
    process.exit(2);
  }
  await new Promise((r) => setTimeout(r, 100));
}

if (fs.existsSync(resFile)) fs.unlinkSync(resFile);
const tmpFile = `${cmdFile}.tmp`;
fs.writeFileSync(tmpFile, JSON.stringify(cmd));
fs.renameSync(tmpFile, cmdFile);

const cmdStart = Date.now();
while (Date.now() - cmdStart < timeoutMs) {
  if (fs.existsSync(resFile)) {
    try {
      const res = JSON.parse(fs.readFileSync(resFile, 'utf8'));
      if (res.id === cmd.id) {
        console.log(JSON.stringify(res, null, 2));
        process.exit(res.ok ? 0 : 1);
      }
    } catch {}
  }
  await new Promise((r) => setTimeout(r, 40));
}

console.error('Timed out waiting for command response:', cmd.id);
process.exit(3);
