import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';

const MAX_BYTES = 5_000_000;
const idOK = id => Number.isSafeInteger(id) && id > 0;
function requireThat(condition, code = 'invalid_image_content', status = 400) {
  if (!condition) throw Object.assign(new Error(code), { code, status });
}
function checkKeys(fields, keys) {
  requireThat(fields && typeof fields === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(fields)) &&
    Object.keys(fields).length === keys.length && keys.every(k => Object.hasOwn(fields, k)), 'invalid_image_fields');
}

// Accept a restricted PNG profile. Reject EXIF, text, embedded profiles and animation.
// Validate every chunk before decompressing, and bound decoded memory independently.
function checkPNG(b) {
  requireThat(b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  let row, height, color, depth, palette, pos = 8, chunks = 0;
  const data = [];
  const optional = new Map([['sRGB',1], ['gAMA',4], ['cHRM',32], ['pHYs',9]]);
  while (pos + 12 <= b.length) {
    const n = b.readUInt32BE(pos), start = pos + 8, end = start + n;
    requireThat(++chunks <= 4096 && end + 4 <= b.length &&
      crc32(b.subarray(pos + 4, end)) === b.readUInt32BE(end));
    const type = b.toString('latin1', pos + 4, start);
    if (pos === 8) {
      requireThat(type === 'IHDR' && n === 13);
      const width = b.readUInt32BE(start);
      height = b.readUInt32BE(start + 4);
      depth = b[start + 8];
      color = b[start + 9];
      const channels = [1,0,3,1,2,0,4][color];
      requireThat(width && height && width * height <= 40_000_000 && channels &&
        (color === 3 ? [1,2,4,8] : color === 0 ? [1,2,4,8,16] : [8,16]).includes(depth) &&
        b.readUIntBE(start + 10, 3) === 0);
      row = Math.ceil(width * channels * depth / 8) + 1;
      requireThat(row * height <= 64 * 1024 * 1024, 'image_dimensions_too_large');
    } else if (type === 'IDAT') {
      requireThat(color !== 3 || palette);
      data.push(b.subarray(start, end));
    } else if (type === 'IEND') {
      requireThat(n === 0 && data.length && end + 4 === b.length);
      const compressed = Buffer.concat(data);
      let decoded;
      try { decoded = inflateSync(compressed, { maxOutputLength: row * height, info: true }); }
      catch { requireThat(false); }
      requireThat(decoded.engine.bytesWritten === compressed.length && decoded.buffer.length === row * height);
      for (let i = 0; i < decoded.buffer.length; i += row) requireThat(decoded.buffer[i] <= 4);
      return;
    } else if (type === 'PLTE') {
      requireThat(!data.length && !palette && ![0,4].includes(color) && n > 0 &&
        n % 3 === 0 && n <= (color === 3 ? 3 * 2 ** depth : 768));
      palette = n / 3;
    } else if (type === 'tRNS') {
      requireThat(!data.length && n > 0 && (color === 3 ? n <= palette :
        (color === 0 && n === 2) || (color === 2 && n === 6)));
    } else {
      requireThat(optional.has(type), 'image_metadata_or_extension_not_allowed');
      requireThat(!data.length && n === optional.get(type));
      optional.delete(type);
    }
    pos = end + 4;
  }
  requireThat(false);
}

// Structural checks for baseline/progressive JPEG, including markers between scans.
// Accept only fixed JFIF/Adobe headers without thumbnails. No EXIF/XMP/IPTC or comments.
function checkJPEG(b) {
  requireThat(b[0] === 255 && b[1] === 216);
  let i = 2, frame = false, quant = false, huffman = false, scans = 0, segments = 0;
  while (i < b.length) {
    requireThat(++segments <= 4096 && b[i++] === 255);
    while (b[i] === 255) ++i;
    const marker = b[i++];
    if (marker === 0xd9) {
      requireThat(scans && i === b.length);
      return;
    }
    requireThat(i + 2 <= b.length);
    const size = b.readUInt16BE(i), start = i + 2, end = i + size;
    requireThat(size >= 2 && end <= b.length);
    i = end;
    if (marker === 0xe0) {
      requireThat(size === 16 && b.toString('latin1', start, start + 5) === 'JFIF\0' &&
        b[end-2] === 0 && b[end-1] === 0, 'image_metadata_or_extension_not_allowed');
    } else if (marker === 0xee) {
      requireThat(size === 14 && b.toString('latin1', start, start + 5) === 'Adobe', 'image_metadata_or_extension_not_allowed');
    } else if (marker === 0xc0 || marker === 0xc2) {
      requireThat(!frame && size >= 11 && b[start] === 8 && [1,3,4].includes(b[start + 5]) &&
        size === 8 + 3 * b[start + 5]);
      const pixels = b.readUInt16BE(start + 1) * b.readUInt16BE(start + 3);
      requireThat(pixels && pixels <= 40_000_000);
      frame = true;
    } else if (marker === 0xdb) {
      requireThat(size >= 67);
      quant = true;
    } else if (marker === 0xc4) {
      requireThat(size >= 20);
      huffman = true;
    } else if (marker === 0xdd) {
      requireThat(size === 4);
    } else if (marker === 0xda) {
      requireThat(frame && quant && huffman && size >= 8 && b[start] <= 4 && size === 6 + 2 * b[start]);
      ++scans;
      while (i < b.length) {
        if (b[i] !== 255) { ++i; continue; }
        if (b[i+1] === 0 || (b[i+1] >= 0xd0 && b[i+1] <= 0xd7)) { i += 2; continue; }
        break;
      }
      requireThat(i > end);
    } else {
      requireThat(false, 'image_metadata_or_extension_not_allowed');
    }
  }
  requireThat(false);
}

function decode(fields) {
  checkKeys(fields, ['base64','mime']);
  const { base64, mime } = fields;
  requireThat(['image/png','image/jpeg'].includes(mime), 'invalid_image_mime');
  requireThat(typeof base64 === 'string' && base64.length && base64.length % 4 === 0, 'invalid_image_base64');
  requireThat(base64.length <= Math.ceil(MAX_BYTES / 3) * 4, 'image_too_large', 413);
  const bytes = Buffer.from(base64, 'base64');
  requireThat(bytes.length <= MAX_BYTES, 'image_too_large', 413);
  requireThat(bytes.toString('base64') === base64, 'invalid_image_base64');
  if (mime === 'image/png') checkPNG(bytes);
  else checkJPEG(bytes);
  return bytes;
}
function photoIds(photos) {
  requireThat(Array.isArray(photos), 'unexpected_photo_shape', 502);
  const ids = Array.from(photos, photo => {
    const raw = photo?.codigoImagem;
    const id = typeof raw === 'string' && /^[1-9]\d*$/.test(raw) ? Number(raw) : raw;
    requireThat(idOK(id), 'unexpected_photo_shape', 502);
    requireThat(photo.processamento === true, 'photo_not_ready', 409);
    return id;
  });
  requireThat(new Set(ids).size === ids.length, 'duplicate_photo_id', 409);
  return ids;
}
function order(fields) {
  checkKeys(fields, ['imageIds']);
  const ids = fields.imageIds;
  requireThat(Array.isArray(ids) && ids.length >= 2 && [...ids].every(idOK) &&
    new Set(ids).size === ids.length, 'invalid_image_order');
  return [...ids];
}
const same = (a,b) => a.length === b.length && a.every((x,i) => x === b[i]);

export function prepareImageOperation(op, fields, photos) {
  const previousImageIds = photoIds(photos);
  if (op === 'upload') {
    const bytes = decode(fields);
    const summary = { mime: fields.mime, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    return { summary, payload: { base64: fields.base64, mime: fields.mime } };
  }
  requireThat(op === 'order', 'invalid_image_operation');
  const imageIds = order(fields), existing = new Set(previousImageIds);
  requireThat(imageIds.length === existing.size && imageIds.every(id => existing.has(id)), 'image_order_not_owned_or_incomplete', 409);
  requireThat(!same(previousImageIds, imageIds), 'image_order_unchanged', 409);
  return { summary: { previousImageIds, imageIds: [...imageIds] }, payload: { imageIds } };
}

export function imageRequest(op, id, payload) {
  requireThat(idOK(id), 'invalid_property_id');
  const prefix = 'imovel/' + id + '/imagem/';
  if (op === 'upload') {
    const bytes = decode(payload), body = new FormData();
    body.append('imagem', new Blob([bytes], { type: payload.mime }), payload.mime === 'image/png' ? 'imovel.png' : 'imovel.jpg');
    return { route: prefix + 'inserir', body };
  }
  requireThat(op === 'order', 'invalid_image_operation');
  return { route: prefix + 'ordem', body: order(payload).map((codigoImagem, i) => ({ codigoImagem, ordemImagem: i + 1 })) };
}

// A queued upload is not verified until a single new processed ID is visible.
// The listing has no original-file hash, so this cannot attest to byte identity.
export function verifyImageOperation(op, payload, photosBefore, photosAfter) {
  try {
    const before = photoIds(photosBefore), after = photoIds(photosAfter);
    const prior = new Set(before);
    const covers = new Map(after.map((id, i) => [id, photosAfter[i].destaque]));
    if (!before.every((id,i) => covers.has(id) && covers.get(id) === photosBefore[i].destaque)) return false;
    if (op === 'order') return before.length === after.length && !same(before, after) && same(order(payload), after);
    if (op !== 'upload' || after.length !== before.length + 1 || !same(before, after.filter(id => prior.has(id)))) return false;
    return !before.length || !photosAfter.some((photo, i) => !prior.has(after[i]) && photo.destaque === true);
  } catch { return false; }
}
