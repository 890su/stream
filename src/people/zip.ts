// A ZIP archive without compression, part by part: «Скачать мои данные» (src/people/export.ts) holds photos and voice, which do
// not shrink, and may be larger than the memory. One file at a time is in memory.
import { crc32 } from 'node:zlib';

export interface ZipFile { name: string; bytes: () => Buffer }

export function* zip(files: Iterable<ZipFile>): Generator<Buffer> {
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const bytes = file.bytes();
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x0800, 2); // names in UTF-8
    common.writeUInt16LE(0, 4); // stored
    common.writeUInt32LE(0x00210000, 6); // 1980-01-01: the dates are inside the files
    common.writeUInt32LE(crc32(bytes), 10);
    common.writeUInt32LE(bytes.length, 14);
    common.writeUInt32LE(bytes.length, 18);
    common.writeUInt16LE(name.length, 22);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    common.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name]);
    offset += head.length + bytes.length;
    yield head;
    yield bytes;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  yield list;
  yield end;
}
