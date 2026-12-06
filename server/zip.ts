import zlib from 'node:zlib';

export interface ZipEntryInput {
  name: string;
  content: Uint8Array | string;
}

export interface ParsedZipEntry {
  name: string;
  isDirectory: boolean;
  content: Buffer;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
}

export interface ParseZipOptions {
  maxEntries?: number;
  maxFileBytes?: number;
  maxTotalUncompressedBytes?: number;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZipBuffer(entries: ZipEntryInput[]): Buffer {
  const encoder = new TextEncoder();
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name.replace(/^\/+/, ''));
    const dataBytes =
      typeof entry.content === 'string'
        ? encoder.encode(entry.content)
        : entry.content;
    const crc = crc32(dataBytes);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(0, 8); // compression: store (0)
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBytes.length, 18);
    localHeader.writeUInt32LE(dataBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const dataBuf = Buffer.from(dataBytes);
    localParts.push(localHeader, Buffer.from(nameBytes), dataBuf);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBytes.length, 20);
    centralHeader.writeUInt32LE(dataBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, Buffer.from(nameBytes));
    offset += 30 + nameBytes.length + dataBytes.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

export function parseZipBuffer(
  zipBuffer: Buffer,
  options?: ParseZipOptions
): ParsedZipEntry[] {
  const maxEntries = options?.maxEntries ?? 4000;
  const maxFileBytes = options?.maxFileBytes ?? 25 * 1024 * 1024;
  const maxTotalUncompressedBytes = options?.maxTotalUncompressedBytes ?? 160 * 1024 * 1024;

  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('Arquivo ZIP inválido ou corrompido.');
  }

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minSearchOffset = Math.max(0, zipBuffer.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minSearchOffset; i--) {
    if (
      zipBuffer[i] === 0x50 &&
      zipBuffer[i + 1] === 0x4b &&
      zipBuffer[i + 2] === 0x05 &&
      zipBuffer[i + 3] === 0x06
    ) {
      const commentLen = zipBuffer.readUInt16LE(i + 20);
      if (i + 22 + commentLen === zipBuffer.length) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Cabeçalho central do arquivo ZIP não encontrado.');
  }

  const diskNumber = zipBuffer.readUInt16LE(eocdOffset + 4);
  const centralDirDisk = zipBuffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || centralDirDisk !== 0) {
    throw new Error('Arquivos ZIP divididos em múltiplos volumes não são suportados.');
  }
  if (totalEntries === 0xffff || centralDirOffset === 0xffffffff || centralDirSize === 0xffffffff) {
    throw new Error('ZIP64 não suportado para pacotes de atualização do site.');
  }
  if (totalEntries > maxEntries) {
    throw new Error(`O arquivo ZIP excede o limite de ${maxEntries} entradas.`);
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new Error('Diretório central do ZIP inválido ou truncado.');
  }

  const entries: ParsedZipEntry[] = [];
  let cursor = centralDirOffset;
  let totalUncompressedBytes = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > centralDirOffset + centralDirSize) {
      throw new Error('Entrada do diretório central do ZIP truncada.');
    }
    const sig = zipBuffer.readUInt32LE(cursor);
    if (sig !== 0x02014b50) {
      throw new Error('Assinatura inválida no diretório central do ZIP.');
    }

    const versionMadeBy = zipBuffer.readUInt16LE(cursor + 4);
    const generalFlag = zipBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = zipBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nextCursor = nameStart + nameLen + extraLen + commentLen;
    if (nextCursor > centralDirOffset + centralDirSize) {
      throw new Error('Metadados de entrada inválidos no arquivo ZIP.');
    }

    const isUtf8 = (generalFlag & 0x0800) !== 0;
    const name = zipBuffer
      .subarray(nameStart, nameStart + nameLen)
      .toString(isUtf8 ? 'utf8' : 'latin1');

    cursor = nextCursor;

    if ((generalFlag & 0x0001) !== 0) {
      throw new Error(`Entrada criptografada não suportada: ${name}`);
    }

    // Reject UNIX symlinks (S_IFLNK = 0o120000)
    const creatorSystem = versionMadeBy >>> 8;
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (creatorSystem === 3 && unixMode === 0o120000) {
      throw new Error(`Links simbólicos não são permitidos no pacote ZIP: ${name}`);
    }

    const isDirectory = name.endsWith('/');
    if (isDirectory) {
      entries.push({
        name,
        isDirectory: true,
        content: Buffer.alloc(0),
        compressedSize: 0,
        uncompressedSize: 0,
        compressionMethod,
      });
      continue;
    }

    if (uncompressedSize > maxFileBytes) {
      throw new Error(
        `O arquivo "${name}" excede o limite de ${(maxFileBytes / (1024 * 1024)).toFixed(0)} MB.`
      );
    }
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > maxTotalUncompressedBytes) {
      throw new Error(
        `O tamanho total descompactado excede ${(maxTotalUncompressedBytes / (1024 * 1024)).toFixed(0)} MB.`
      );
    }

    if (localHeaderOffset + 30 > centralDirOffset) {
      throw new Error(`Cabeçalho local inválido para "${name}".`);
    }
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Assinatura local inválida para "${name}".`);
    }

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > centralDirOffset) {
      throw new Error(`Dados comprimidos truncados para "${name}".`);
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let content: Buffer;

    if (compressionMethod === 0) {
      content = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      try {
        content = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: maxFileBytes,
        });
      } catch {
        throw new Error(`Falha ao descompactar "${name}" no arquivo ZIP.`);
      }
    } else {
      throw new Error(
        `Método de compressão (${compressionMethod}) não suportado para "${name}". Use Deflate ou Store.`
      );
    }

    if (content.length !== uncompressedSize) {
      throw new Error(`Tamanho inconsistente ao extrair "${name}".`);
    }

    if (crc32(content) !== expectedCrc) {
      throw new Error(`Falha na verificação de integridade (CRC-32) de "${name}".`);
    }

    entries.push({
      name,
      isDirectory: false,
      content,
      compressedSize,
      uncompressedSize: content.length,
      compressionMethod,
    });
  }

  return entries;
}

