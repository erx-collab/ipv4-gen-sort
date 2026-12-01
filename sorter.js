const fs = require('node:fs');
const path = require('node:path');
const { isIPv4 } = require('node:net');
const { DATA, withOutput, report, run } = require('./ip');

const BLOCK = 64 * 1024;
const MAX_ITEMS = 1_048_576;

function readText(file, visit) {
  const buffer = Buffer.alloc(BLOCK);
  const fd = fs.openSync(file, 'r');
  let tail = '';
  let row = 0;

  function parse(line) {
    row++;
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!isIPv4(line)) throw new Error(`Invalid IPv4 on line ${row}`);

    const [a, b, c, d] = line.split('.').map(Number);
    visit(((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
  }

  try {
    let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, BLOCK, null)) > 0) {
      const lines = (tail + buffer.toString('latin1', 0, bytes)).split('\n');
      tail = lines.pop();

      for (const line of lines) parse(line);
      if (tail.length > 16) throw new Error(`Invalid IPv4 on line ${row + 1}`);
    }
    if (tail) parse(tail);
  } finally {
    fs.closeSync(fd);
  }
}

function makeSorter(descending, write) {
  const buckets = Array.from({ length: 256 }, () => Buffer.alloc(BLOCK));
  const offsets = new Uint32Array(256);
  const block = Buffer.alloc(BLOCK);
  const numbers = new Uint32Array(MAX_ITEMS);

  function readBinary(file, visit) {
    const fd = fs.openSync(file, 'r');

    try {
      let remaining = fs.fstatSync(fd).size;

      while (remaining > 0) {
        const size = Math.min(remaining, BLOCK);
        let filled = 0;

        while (filled < size) {
          const read = fs.readSync(fd, block, filled, size - filled, null);
          if (!read) throw new Error('Unexpected end of bucket');
          filled += read;
        }

        for (let offset = 0; offset < size; offset += 4) {
          visit(block.readUInt32BE(offset));
        }
        remaining -= size;
      }
    } finally {
      fs.closeSync(fd);
    }
  }

  function partition(folder, depth, scan) {
    const files = buckets.map((_, i) => path.join(folder, `${i}.bin`));
    const shift = 24 - 8 * depth;

    function flush(i) {
      if (offsets[i] === 0) return;
      fs.appendFileSync(files[i], buckets[i].subarray(0, offsets[i]));
      offsets[i] = 0;
    }

    scan(ip => {
      const i = (ip >>> shift) & 255;
      buckets[i].writeUInt32BE(ip, offsets[i]);
      offsets[i] += 4;
      if (offsets[i] === BLOCK) flush(i);
    });

    for (let i = 0; i < 256; i++) flush(i);
    return files;
  }

  function emit(folder, files, depth, prefix) {
    for (let k = 0; k < 256; k++) {
      const i = descending ? 255 - k : k;
      const file = files[i];
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat) continue;

      const count = stat.size / 4;
      const nextPrefix = (prefix * 256 + i) >>> 0;

      if (depth === 4) {
        for (let j = 0; j < count; j++) write(nextPrefix);
      } else if (count <= MAX_ITEMS) {
        let index = 0;
        readBinary(file, ip => {
          numbers[index++] = ip;
        });

        const sorted = numbers.subarray(0, count).sort();
        for (let j = 0; j < count; j++) {
          write(sorted[descending ? count - 1 - j : j]);
        }
      } else {
        const subdir = fs.mkdtempSync(path.join(folder, 'split-'));
        const children = partition(subdir, depth, visit => readBinary(file, visit));

        fs.unlinkSync(file);
        emit(subdir, children, depth + 1, nextPrefix);
        fs.rmdirSync(subdir);
        continue;
      }

      fs.unlinkSync(file);
    }
  }

  return { partition, emit };
}

run(() => {
  const order = process.argv[2] ?? 'asc';
  if (order !== 'asc' && order !== 'desc') {
    throw new Error('Usage: node sorter.js [asc|desc] [input.txt]');
  }

  const input = process.argv[3] ?? path.join(DATA, 'ips.txt');
  const name = `sorted-${order}.txt`;
  const start = performance.now();
  let count = 0;

  withOutput(name, write => {
    const root = fs.mkdtempSync(path.join(DATA, '.buckets-'));

    try {
      const { partition, emit } = makeSorter(order === 'desc', write);

      const files = partition(root, 0, visit => {
        readText(input, ip => {
          visit(ip);
          count++;
          if (count % 10_000_000 === 0) report('Distributing', count, start);
        });
      });

      report('Distributed', count, start);
      emit(root, files, 1, 0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  report(`Sorted ${DATA}/${name}`, count, start);
});