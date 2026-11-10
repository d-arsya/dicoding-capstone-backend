import { Injectable } from '@nestjs/common';
import {
  BinaryBitmap,
  BarcodeFormat,
  DecodeHintType,
  HybridBinarizer,
  QRCodeReader,
  RGBLuminanceSource,
} from '@zxing/library';
import sharp, { type Metadata, type OutputInfo } from 'sharp';

const MAX_DIMENSION = 4096;
const MAX_PAYLOAD_LENGTH = 4096;

@Injectable()
export class QrisService {
  async decodeAndValidate(buffer: Buffer): Promise<string> {
    let metadata: Metadata;
    try {
      metadata = await sharp(buffer, {
        limitInputPixels: MAX_DIMENSION * MAX_DIMENSION,
      }).metadata();
    } catch {
      throw new Error('QRIS_IMAGE_INVALID');
    }
    if (
      !metadata.width ||
      !metadata.height ||
      metadata.width > MAX_DIMENSION ||
      metadata.height > MAX_DIMENSION
    ) {
      throw new Error('QRIS_IMAGE_INVALID');
    }

    let data: Buffer;
    let info: OutputInfo;
    try {
      const raw = await sharp(buffer, {
        limitInputPixels: MAX_DIMENSION * MAX_DIMENSION,
      })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      data = raw.data;
      info = raw.info;
    } catch {
      throw new Error('QRIS_IMAGE_INVALID');
    }
    const source = new RGBLuminanceSource(
      new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
      info.width,
      info.height,
    );
    const reader = new QRCodeReader();
    try {
      const hints = new Map<DecodeHintType, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const result = reader.decode(
        new BinaryBitmap(new HybridBinarizer(source)),
        hints,
      );
      return validateQrisPayload(result.getText());
    } catch {
      throw new Error('QRIS_PAYLOAD_INVALID');
    } finally {
      reader.reset();
    }
  }
}

export function validateQrisPayload(payload: string): string {
  if (
    payload.length === 0 ||
    payload.length > MAX_PAYLOAD_LENGTH ||
    Buffer.byteLength(payload, 'utf8') !== payload.length
  ) {
    throw new Error('QRIS_PAYLOAD_INVALID');
  }

  const fields = parseTlv(payload);
  if (fields.get('00') !== '01') throw new Error('QRIS_PAYLOAD_INVALID');
  const initiationMethod = fields.get('01');
  if (initiationMethod === '12') throw new Error('QRIS_PAYLOAD_INVALID');
  if (initiationMethod !== undefined && initiationMethod !== '11') {
    throw new Error('QRIS_PAYLOAD_INVALID');
  }

  const hasQrisMerchantAccount = [...fields.entries()]
    .filter(([tag]) => Number(tag) >= 26 && Number(tag) <= 51)
    .some(([, value]) => value.includes('ID.CO.QRIS.WWW'));
  if (!hasQrisMerchantAccount || !hasValidCrc(payload)) {
    throw new Error('QRIS_PAYLOAD_INVALID');
  }
  return payload;
}

function parseTlv(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  let offset = 0;
  while (offset < payload.length) {
    if (offset + 4 > payload.length) throw new Error('QRIS_PAYLOAD_INVALID');
    const tag = payload.slice(offset, offset + 2);
    const lengthText = payload.slice(offset + 2, offset + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) {
      throw new Error('QRIS_PAYLOAD_INVALID');
    }
    if (fields.has(tag)) throw new Error('QRIS_PAYLOAD_INVALID');
    const length = Number(lengthText);
    const valueStart = offset + 4;
    const valueEnd = valueStart + length;
    if (valueEnd > payload.length) throw new Error('QRIS_PAYLOAD_INVALID');
    fields.set(tag, payload.slice(valueStart, valueEnd));
    offset = valueEnd;
  }
  if (!fields.has('63')) throw new Error('QRIS_PAYLOAD_INVALID');
  return fields;
}

function hasValidCrc(payload: string): boolean {
  if (payload.length < 8 || payload.slice(-8, -4) !== '6304') return false;
  const crcField = payload.slice(-4).toUpperCase();
  const input = payload.slice(0, -4);
  return crc16(input) === crcField;
}

function crc16(input: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(input, 'ascii')) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
