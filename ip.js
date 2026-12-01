const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, 'data');
const TOTAL = 2 ** 32;
const RAM_TARGET = 200_000_000;

function formatIP(ip) {
  return `${ip >>> 24}.${(ip >>> 16) & 255}.${(ip >>> 8) & 255}.${ip & 255}`;
}

function withOutput(name, produce) {
  fs.mkdirSync(DATA, { recursive: true });
  const temp = fs.mkdtempSync(path.join(DATA, '.output-'));
  const draft = path.join(temp, 'result.txt');

  try {
    const fd = fs.openSync(draft, 'wx');
    try {
      let batch = '';

      produce(ip => {
        batch += formatIP(ip) + '\n';
        if (batch.length >= 64 * 1024) {
          fs.writeFileSync(fd, batch);
          batch = '';
        }
      });

      if (batch) fs.writeFileSync(fd, batch);
    } finally {
      fs.closeSync(fd);
    }

    fs.renameSync(draft, path.join(DATA, name));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function report(label, count, start) {
  const seconds = (performance.now() - start) / 1000;
  const peak = process.resourceUsage().maxRSS * 1024;
  const speed = Math.round(count / Math.max(seconds, 0.001));

  console.log(
    `${label}: ${count} IP | ${seconds.toFixed(2)} s | ` +
    `${speed} IP/s | peak RSS ${(peak / 1e6).toFixed(2)} MB`
  );
  if (peak > RAM_TARGET) console.warn('Peak RSS exceeded 200 MB.');
}

function run(main) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { DATA, TOTAL, withOutput, report, run };