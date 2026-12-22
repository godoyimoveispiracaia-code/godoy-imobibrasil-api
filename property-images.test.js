import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { prepareImageOperation as prepare, imageRequest as request, verifyImageOperation as verify } from './property-images.js';

// Local one-pixel PNG and JPEG fixtures. All tests stay offline.
const png = { mime: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQI12P4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC' };
const jpg = { mime: 'image/jpeg', base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z' };
const fields = (b, mime=png.mime) => ({ base64: b.toString('base64'), mime });
const bytes = f => Buffer.from(f.base64, 'base64');
const photo = (codigoImagem, destaque = false) => ({ codigoImagem, destaque, processamento: true });
const a = photo('11', true), b = photo(22), c = photo(33);
const photos = [a,b];
const order = { imageIds: [22,11] };

test('upload preview exposes only type, size and digest; multipart uses fixed name and exact bytes', async () => {
  for (const f of [png,jpg]) {
    const { summary, payload } = prepare('upload',f,[]);
    assert.deepEqual(summary, { mime: f.mime, bytes: bytes(f).length,
      sha256: createHash('sha256').update(bytes(f)).digest('hex') });
    assert.deepEqual(payload, f);
    const { route, body } = request('upload',17,payload);
    assert.equal(route, 'imovel/17/imagem/inserir');
    assert.ok(body instanceof FormData);
    assert.deepEqual([...body.keys()], ['imagem']);
    const file = body.get('imagem');
    assert.equal(file.type,f.mime);
    assert.equal(file.name,f === png ? 'imovel.png' : 'imovel.jpg');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes(f));
  }
});

test('reject URLs, extra keys, malformed base64, oversized data, mismatched MIME, truncation and trailing bytes', () => {
  for (const bad of [
    { ...png, url:'https://example.org' }, { ...png, base64:'https://example.org/' },
    { ...png, base64:'data:image/png;base64,' + png.base64 }, { ...png, base64:png.base64+'    ' },
    { ...png, mime:jpg.mime }, { ...jpg, mime:'image/gif' }, { ...jpg, base64: '' },
    fields(Buffer.from('<svg/>')), fields(Buffer.from([255,216,255,217]), jpg.mime),
    ...[png,jpg].flatMap(f => [fields(bytes(f).subarray(0,-1),f.mime), fields(Buffer.concat([bytes(f),Buffer.of(1)]),f.mime)])
  ]) {
    assert.throws(() => prepare('upload',bad,[]), /invalid_image/);
    assert.throws(() => request('upload',1,bad), /invalid_image/);
  }
  assert.throws(() => prepare('upload',fields(Buffer.alloc(5_000_001)),[]), { code:'image_too_large',status:413 });
});

test('reject embedded EXIF GPS, text, bad CRC and invalid deflate streams', () => {
  const j = bytes(jpg), p = bytes(png);
  const exif = Buffer.from('\xff\xe1\x00\x0bExif\0\0GPS','latin1');
  for (const pos of [2,j.length-2]) {
    const b = Buffer.concat([j.subarray(0,pos),exif,j.subarray(pos)]);
    assert.throws(() => prepare('upload',fields(b,jpg.mime),[]), /image_metadata/);
  }
  for (const type of ['eXIf','iTXt','tEXt','zTXt']) {
    const chunk = Buffer.from('\0\0\0\x03' + type + 'GPS\0\0\0\0','latin1');
    chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
    const b = Buffer.concat([p.subarray(0,33),chunk,p.subarray(33)]);
    assert.throws(() => prepare('upload',fields(b),[]), /image_metadata/);
  }
  p[41] = 0;
  assert.throws(() => prepare('upload',fields(p),[]), /invalid_image_content/);
  p.writeUInt32BE(crc32(p.subarray(37,53)),53);
  assert.throws(() => prepare('upload',fields(p),[]), /invalid_image_content/);
});

test('order requires a complete changed permutation and sends 1-based order', () => {
  const input = structuredClone(order);
  const { summary,payload } = prepare('order',input,photos);
  input.imageIds.reverse();
  assert.deepEqual(summary,{ previousImageIds:[11,22],imageIds:[22,11] });
  assert.deepEqual(request('order',42,payload),{route:'imovel/42/imagem/ordem',
    body:[{codigoImagem:22,ordemImagem:1},{codigoImagem:11,ordemImagem:2}]});
  for (const imageIds of [[],[11],[11,11],[22,33],[11,22],[11,22,33],['22',11],[null,22],[-1,11]]) {
    assert.throws(() => prepare('order',{imageIds},photos), /image_order/);
  }
  for (const list of [[a,a],[a,{...b,processamento:false}],[a,{}],null]) {
    assert.throws(() => prepare('order',order,list), /photo/);
  }
  assert.throws(() => request('order','42/../',order), /invalid_property_id/);
  assert.throws(() => request('delete',42,order), /invalid_image_operation/);
  assert.throws(() => prepare('delete',order,photos), /invalid_image_operation/);
});

test('order verification requires exact sequence, unchanged cover and all IDs ready', () => {
  assert.equal(verify('order',order,photos,[b,a]),true);
  for (const after of [photos,[b,c],[b,a,c],[b,b],[b,{...a,destaque:false}],[b,{...a,processamento:false}],null])
    assert.equal(verify('order',order,photos,after),false);
});

test('upload verification waits for one new processed ID and preserves prior sequence and cover', () => {
  assert.equal(verify('upload',png,[],[a]),true);
  assert.equal(verify('upload',png,photos,[a,b,c]),true);
  for (const after of [photos,[a,c],[a,b,c,photo(44)],[b,a,c],[a,b,b],[a,b,{...c,processamento:false}],
      [a,b,{...c,destaque:true}],[{...a,destaque:false},b,c],null])
    assert.equal(verify('upload',png,photos,after),false);
});
