const { DATA, TOTAL, withOutput, report, run } = require('./ip');

run(() => {
  const arg = process.argv[2] ?? '1000000';
  const count = Number(arg);

  if (!/^\d+$/.test(arg) || count < 1 || count > TOTAL) {
    throw new Error('Usage: node generator.js [1..4294967296]');
  }

  let ip = Math.floor(Math.random() * TOTAL);
  const step = 2 * Math.floor(Math.random() * (TOTAL / 2)) + 1;
  const start = performance.now();

  withOutput('ips.txt', write => {
    for (let i = 0; i < count; i++) {
      write(ip);
      ip = (ip + step) >>> 0;

      if ((i + 1) % 10_000_000 === 0 && i + 1 < count) {
        report('Generating', i + 1, start);
      }
    }
  });

  report(`Generated ${DATA}/ips.txt`, count, start);
});