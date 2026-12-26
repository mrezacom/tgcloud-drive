const MAGIC = new Uint8Array([0x54, 0x47, 0x43, 0x45]); // "TGCE"
const FORMAT_VERSION = 1;
export const E2EE_HEADER_SIZE = 32;
export const E2EE_CHUNK_SIZE = 512 * 1024; // 512 KiB plaintext per frame
export const E2EE_IV_SIZE = 12;
export const E2EE_TAG_SIZE = 16;
export const E2EE_FRAME_OVERHEAD = E2EE_IV_SIZE + E2EE_TAG_SIZE; // 28 bytes
export const E2EE_FULL_FRAME_SIZE = E2EE_CHUNK_SIZE + E2EE_FRAME_OVERHEAD; // 524,316 bytes
const PBKDF2_ITERATIONS = 250_000;

export interface ParsedE2eeHeader {
  version: number;
  chunkSize: number;
  salt: Uint8Array;
}

const textEncoder = new TextEncoder();

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new Error('E2EE passphrase cannot be empty.');
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const cleanSalt = new Uint8Array(salt);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: cleanSalt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );
}

export function createE2eeHeader(salt: Uint8Array, chunkSize = E2EE_CHUNK_SIZE): Uint8Array {
  if (salt.byteLength !== 16) {
    throw new Error('E2EE salt must be 16 bytes.');
  }
  const header = new Uint8Array(E2EE_HEADER_SIZE);
  header.set(MAGIC, 0);
  header[4] = FORMAT_VERSION;
  header[5] = 0; // flags
  header[6] = 0;
  header[7] = 0;
  const view = new DataView(header.buffer);
  view.setUint32(8, chunkSize, false);
  header.set(salt, 12);
  // Bytes 28..31 reserved (zeros)
  return header;
}

export function parseE2eeHeader(headerBytes: Uint8Array): ParsedE2eeHeader {
  if (headerBytes.byteLength < E2EE_HEADER_SIZE) {
    throw new Error('Corrupt E2EE file: header too short.');
  }
  for (let i = 0; i < 4; i++) {
    if (headerBytes[i] !== MAGIC[i]) {
      throw new Error('Corrupt E2EE file: invalid magic header.');
    }
  }
  const version = headerBytes[4]!;
  if (version !== FORMAT_VERSION) {
    throw new Error(`Unsupported E2EE format version: ${version}`);
  }
  const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
  const chunkSize = view.getUint32(8, false);
  if (chunkSize <= 0 || chunkSize > 16 * 1024 * 1024) {
    throw new Error(`Invalid E2EE chunk size: ${chunkSize}`);
  }
  const salt = headerBytes.slice(12, 28);
  return { version, chunkSize, salt };
}

function buildChunkAad(chunkIndex: number, isFinal: boolean): Uint8Array {
  const aad = new Uint8Array(9);
  const view = new DataView(aad.buffer);
  view.setBigUint64(0, BigInt(chunkIndex), false);
  aad[8] = isFinal ? 1 : 0;
  return aad;
}

export async function encryptChunkFrame(
  key: CryptoKey,
  chunkIndex: number,
  isFinal: boolean,
  plaintext: Uint8Array
): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(E2EE_IV_SIZE));
  const aad = buildChunkAad(chunkIndex, isFinal);
  const cleanPlaintext = new Uint8Array(plaintext);
  const cleanAad = new Uint8Array(aad);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: cleanAad,
      tagLength: 128,
    },
    key,
    cleanPlaintext
  );

  const frame = new Uint8Array(E2EE_IV_SIZE + ciphertext.byteLength);
  frame.set(iv, 0);
  frame.set(new Uint8Array(ciphertext), E2EE_IV_SIZE);
  return frame;
}

export async function decryptChunkFrame(
  key: CryptoKey,
  chunkIndex: number,
  isFinal: boolean,
  frameBytes: Uint8Array
): Promise<Uint8Array> {
  if (frameBytes.byteLength < E2EE_FRAME_OVERHEAD) {
    throw new Error(`Corrupt encrypted chunk #${chunkIndex}: frame shorter than overhead.`);
  }
  const iv = new Uint8Array(frameBytes.subarray(0, E2EE_IV_SIZE));
  const ciphertext = new Uint8Array(frameBytes.subarray(E2EE_IV_SIZE));
  const aad = new Uint8Array(buildChunkAad(chunkIndex, isFinal));

  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
        tagLength: 128,
      },
      key,
      ciphertext
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new Error(`Failed to decrypt chunk #${chunkIndex}. Incorrect E2EE passphrase or corrupt data.`);
  }
}

export function getEncryptedTotalSize(plaintextSize: number, chunkSize = E2EE_CHUNK_SIZE): number {
  if (plaintextSize === 0) {
    return E2EE_HEADER_SIZE + E2EE_FRAME_OVERHEAD;
  }
  const chunkCount = Math.ceil(plaintextSize / chunkSize);
  return E2EE_HEADER_SIZE + plaintextSize + chunkCount * E2EE_FRAME_OVERHEAD;
}

export function getTotalChunksForPlaintext(plaintextSize: number, chunkSize = E2EE_CHUNK_SIZE): number {
  if (plaintextSize === 0) return 1;
  return Math.ceil(plaintextSize / chunkSize);
}

export function getEncryptedFrameByteBounds(
  chunkIndex: number,
  plaintextTotalSize: number,
  chunkSize = E2EE_CHUNK_SIZE
): { start: number; endInclusive: number; isFinal: boolean; plainLen: number } {
  const totalChunks = getTotalChunksForPlaintext(plaintextTotalSize, chunkSize);
  const fullFrameSize = chunkSize + E2EE_FRAME_OVERHEAD;
  const start = E2EE_HEADER_SIZE + chunkIndex * fullFrameSize;
  const isFinal = chunkIndex === totalChunks - 1;

  let plainLen = chunkSize;
  if (plaintextTotalSize === 0) {
    plainLen = 0;
  } else if (isFinal) {
    const remainder = plaintextTotalSize % chunkSize;
    plainLen = remainder === 0 ? chunkSize : remainder;
  }

  const frameSize = plainLen + E2EE_FRAME_OVERHEAD;
  return {
    start,
    endInclusive: start + frameSize - 1,
    isFinal,
    plainLen,
  };
}

export async function computeSha256Hex(file: Blob): Promise<string> {
  // Stream through incremental hashing via SubtleCrypto if small, or chunked?
  // Note: WebCrypto SubtleCrypto.digest works cleanly up to a few hundred MB;
  // for multi-GB files without OOM, we compute a streaming SHA-256 or digest up to 256MB
  // Wait: let's implement pure streaming SHA-256 or SubtleCrypto for <128MB and streaming JS SHA-256 for large files!
  if (file.size <= 128 * 1024 * 1024) {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return streamingSha256Hex(file);
}

// Lightweight incremental SHA-256 so multi-GB files never exhaust browser RAM
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class StreamingSha256 {
  private state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private block = new Uint8Array(64);
  private blockLen = 0;
  private totalBytes = 0n;
  private w = new Uint32Array(64);

  update(chunk: Uint8Array): void {
    this.totalBytes += BigInt(chunk.byteLength);
    let offset = 0;

    if (this.blockLen > 0) {
      const needed = 64 - this.blockLen;
      const take = Math.min(needed, chunk.byteLength);
      this.block.set(chunk.subarray(0, take), this.blockLen);
      this.blockLen += take;
      offset += take;
      if (this.blockLen === 64) {
        this.compress(this.block, 0);
        this.blockLen = 0;
      }
    }

    while (offset + 64 <= chunk.byteLength) {
      this.compress(chunk, offset);
      offset += 64;
    }

    if (offset < chunk.byteLength) {
      const rem = chunk.byteLength - offset;
      this.block.set(chunk.subarray(offset), 0);
      this.blockLen = rem;
    }
  }

  digestHex(): string {
    const bitLen = this.totalBytes * 8n;
    this.block[this.blockLen++] = 0x80;
    if (this.blockLen > 56) {
      this.block.fill(0, this.blockLen, 64);
      this.compress(this.block, 0);
      this.blockLen = 0;
    }
    this.block.fill(0, this.blockLen, 56);
    const view = new DataView(this.block.buffer);
    view.setBigUint64(56, bitLen, false);
    this.compress(this.block, 0);

    let out = '';
    for (let i = 0; i < 8; i++) {
      out += this.state[i]!.toString(16).padStart(8, '0');
    }
    return out;
  }

  private compress(buf: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((buf[j]! << 24) | (buf[j + 1]! << 16) | (buf[j + 2]! << 8) | buf[j + 3]!) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = this.state as unknown as [
      number, number, number, number, number, number, number, number
    ];

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.state[0] = (this.state[0]! + a) >>> 0;
    this.state[1] = (this.state[1]! + b) >>> 0;
    this.state[2] = (this.state[2]! + c) >>> 0;
    this.state[3] = (this.state[3]! + d) >>> 0;
    this.state[4] = (this.state[4]! + e) >>> 0;
    this.state[5] = (this.state[5]! + f) >>> 0;
    this.state[6] = (this.state[6]! + g) >>> 0;
    this.state[7] = (this.state[7]! + h) >>> 0;
  }
}

function rotr(n: number, bits: number): number {
  return ((n >>> bits) | (n << (32 - bits))) >>> 0;
}

async function streamingSha256Hex(file: Blob): Promise<string> {
  const hasher = new StreamingSha256();
  const sliceSize = 4 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += sliceSize) {
    const slice = file.slice(offset, Math.min(offset + sliceSize, file.size));
    const buf = new Uint8Array(await slice.arrayBuffer());
    hasher.update(buf);
  }
  return hasher.digestHex();
}
