// Read-only CI evidence for patchelf #686. Never execute a toolchain binary.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const maximumFile = 512 * 1024 * 1024;
const maximumTable = 32 * 1024 * 1024;

export function inspectElf(path) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    if (size > maximumFile) throw new Error('ELF evidence file exceeds its finite bound');
    const read = (offset, length) => {
      if (![offset, length].every(Number.isSafeInteger) || offset < 0 || length < 0 ||
          length > maximumTable || offset + length > size) throw new Error('Invalid ELF table extent');
      const buffer = Buffer.alloc(length);
      if (readSync(fd, buffer, 0, length, offset) !== length) throw new Error('Truncated ELF evidence');
      return buffer;
    };
    if (size < 4 || read(0, 4).toString('hex') !== '7f454c46') return undefined;
    const header = read(0, 64);
    if (header[4] !== 2 || header[5] !== 1) throw new Error('Expected the x86_64 toolchain ELF64 little-endian format');
    const number = (buffer, offset) => {
      const value = Number(buffer.readBigUInt64LE(offset));
      if (!Number.isSafeInteger(value)) throw new Error('ELF offset exceeds exact integer range');
      return value;
    };
    const sectionOffset = number(header, 40);
    const sectionSize = header.readUInt16LE(58);
    let sectionCount = header.readUInt16LE(60);
    let namesIndex = header.readUInt16LE(62);
    if (sectionOffset) {
      if (sectionSize !== 64) throw new Error('Unexpected ELF section header size');
      const first = read(sectionOffset, 64);
      if (!sectionCount) sectionCount = number(first, 32);
      if (namesIndex === 0xffff) namesIndex = first.readUInt32LE(40);
    } else if (sectionCount) throw new Error('Missing ELF section table');
    const table = sectionCount ? read(sectionOffset, sectionCount * sectionSize) : Buffer.alloc(0);
    const sections = Array.from({ length: sectionCount }, (_, index) => {
      const entry = table.subarray(index * 64, (index + 1) * 64);
      return { name: entry.readUInt32LE(0), type: entry.readUInt32LE(4), offset: number(entry, 24),
        size: number(entry, 32), link: entry.readUInt32LE(40), entrySize: number(entry, 56) };
    });
    const contents = index => {
      const section = sections[index];
      if (!section) throw new Error('Invalid ELF string-table index');
      return read(section.offset, section.size);
    };
    const text = (buffer, offset) => {
      if (offset >= buffer.length) throw new Error('Invalid ELF string offset');
      const end = buffer.indexOf(0, offset);
      if (end < 0) throw new Error('Unterminated ELF string');
      return buffer.subarray(offset, Math.min(end, offset + 512)).toString('utf8');
    };
    const sectionNames = sectionCount ? contents(namesIndex) : Buffer.alloc(0);
    const invalidSymbols = [];
    let symbolCount = 0;
    for (const section of sections) {
      if (![2, 11].includes(section.type)) continue; // SHT_SYMTAB / SHT_DYNSYM
      if (section.entrySize !== 24 || section.size % 24) throw new Error('Unexpected ELF symbol table layout');
      const symbols = read(section.offset, section.size);
      const names = contents(section.link);
      for (let offset = 0; offset < symbols.length; offset += 24) {
        symbolCount++;
        const index = symbols.readUInt16LE(offset + 6);
        // Undefined and reserved indices (ABS, COMMON, XINDEX, processor values)
        // are not ordinary section references and must never be diagnosed here.
        if (index === 0 || index >= 0xff00 || index < sectionCount) continue;
        if (invalidSymbols.length >= 100) throw new Error('ELF invalid-symbol evidence exceeds its finite bound');
        invalidSymbols.push({ table: text(sectionNames, section.name), ordinal: offset / 24,
          name: text(names, symbols.readUInt32LE(offset)), sectionIndex: index });
      }
    }
    const hash = createHash('sha256');
    const block = Buffer.alloc(64 * 1024);
    for (let offset = 0; offset < size;) {
      const count = readSync(fd, block, 0, Math.min(block.length, size - offset), offset);
      if (!count) throw new Error('ELF evidence changed during hashing');
      hash.update(block.subarray(0, count));
      offset += count;
    }
    return { path, bytes: size, sha256: hash.digest('hex'), sectionCount, symbolCount, invalidSymbols };
  } finally { closeSync(fd); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = process.argv[2];
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64' ||
      !process.env.RUNNER_TEMP || !output || resolve(output) !== join(resolve(process.env.RUNNER_TEMP), 'nix-rust-elf.json')) {
    throw new Error('ELF evidence collection is limited to the x86_64 Linux CI runner temporary directory');
  }
  const roots = readdirSync('/nix/store').filter(name =>
    /^[a-z0-9]{32}-(?:rustc-\d+\.\d+\.\d+-x86_64-unknown-linux-gnu|rust-default-\d+\.\d+\.\d+)$/.test(name));
  if (!roots.length || roots.length > 16) throw new Error('Missing or ambiguous installed Rust toolchain');
  const files = new Set();
  for (const root of roots) {
    for (const directory of ['bin', 'lib', 'libexec']) {
      const base = join('/nix/store', root, directory);
      if (!existsSync(base)) continue;
      for (const name of readdirSync(base, { withFileTypes: true })) {
        const path = join(base, name.name);
        if (!statSync(path).isFile()) continue;
        const actual = realpathSync(path);
        if (!actual.startsWith('/nix/store/')) throw new Error('Toolchain file leaves the immutable store');
        files.add(actual);
      }
    }
  }
  if (!files.size || files.size > 100) throw new Error('Toolchain file inventory exceeds its finite bound');
  const reports = [...files].sort().map(inspectElf).filter(Boolean);
  if (!reports.length) throw new Error('No installed ELF toolchain file was inspected');
  writeFileSync(output, `${JSON.stringify({ version: 1, reports }, null, 2)}\n`, { flag: 'wx' });
  console.log(`Recorded ${reports.length} immutable ELF files and ${reports.reduce((n, r) => n + r.invalidSymbols.length, 0)} invalid ordinary symbol references`);
}
