const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const maxBytes = 256 * 1024 * 1024;
const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
});

function crc(bytes) {
    let n = -1;
    for (const byte of bytes) n = table[(n ^ byte) & 255] ^ (n >>> 8);
    return ~n >>> 0;
}

function header(size, signature, fields) {
    const view = new DataView(new ArrayBuffer(size));
    view.setUint32(0, signature, true);
    let offset = 4;
    for (const field of fields) {
        if (Array.isArray(field)) {
            view.setUint32(offset, field[0], true);
            offset += 4;
        } else {
            view.setUint16(offset, field, true);
            offset += 2;
        }
    }
    return view.buffer;
}

export async function zipFiles(files) {
    const entries = [], directory = [];
    let offset = 0, length = 0, total = 0;
    const date = new Date();
    const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    for (const [path, value] of files) {
        const name = encoder.encode(path);
        const blob = new Blob([value]);
        total += blob.size;
        if (total > maxBytes) throw Error('size');
        const checksum = crc(new Uint8Array(await blob.arrayBuffer()));
        const compressed = path.endsWith('.webp') ? blob :
            await new Response(blob.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
        const fields = [20, 2048, compressed === blob ? 0 : 8, time, day, [checksum], [compressed.size], [blob.size], name.length, 0];
        entries.push(header(30, 0x04034b50, fields), name, compressed);
        directory.push(header(46, 0x02014b50, [20, ...fields, 0, 0, 0, [0], [offset]]), name);
        offset += 30 + name.length + compressed.size;
        length += 46 + name.length;
    }
    return new Blob([...entries, ...directory, header(22, 0x06054b50, [0, 0, files.size, files.size, [length], [offset], 0])],
        { type: 'application/zip' });
}

export async function unzipFiles(file, allowed) {
    if (file.size < 22 || file.size > maxBytes + 1024 * 1024) throw Error('size');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const short = i => view.getUint16(i, true);
    const long = i => view.getUint32(i, true);
    const end = bytes.length - 22;
    const files = new Map();
    let offset = long(end + 16), total = 0;
    if (long(end) !== 0x06054b50 || offset + long(end + 12) !== end || short(end + 10) > allowed.size) throw Error('zip');
    for (let i = 0; i < short(end + 10); i++) {
        if (long(offset) !== 0x02014b50 || (short(offset + 8) & 1)) throw Error('zip');
        const method = short(offset + 10), expected = long(offset + 16);
        const packed = long(offset + 20), size = long(offset + 24), n = short(offset + 28);
        const path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + n));
        const local = long(offset + 42);
        const start = local + 30 + short(local + 26) + short(local + 28);
        total += size;
        if (!allowed.has(path) || files.has(path) || ![0, 8].includes(method) || total > maxBytes ||
            size > allowed.get(path) || long(local) !== 0x04034b50 || short(local + 8) !== method ||
            start + packed > long(end + 16) || decoder.decode(bytes.subarray(local + 30, local + 30 + short(local + 26))) !== path) throw Error('zip');
        let data = bytes.subarray(start, start + packed);
        if (method === 8) {
            const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            data = new Uint8Array(size);
            let cursor = 0;
            const reader = stream.getReader();
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    data.set(value, cursor);
                    cursor += value.length;
                }
            } finally { await reader.cancel(); }
            if (cursor !== size) throw Error('zip');
        }
        if (data.length !== size || crc(data) !== expected) throw Error('zip');
        files.set(path, data);
        offset += 46 + n + short(offset + 30) + short(offset + 32);
    }
    if (offset !== end) throw Error('zip');
    return files;
}
