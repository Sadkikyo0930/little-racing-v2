// Optional offline build: Node 24, meshoptimizer 0.24.0, sharp 0.35.6.
// Only the models used to spin the display stand are written. Race models,
// animated wheel rigs, unlocks and saved vehicles do not depend on these files.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { MeshoptEncoder: encoder, MeshoptSimplifier: simplifier } = require('meshoptimizer');
const root = path.resolve(__dirname, '../docs/assets');
const meshopt = 'EXT_meshopt_compression';
const pad = n => (n + 3) & ~3;
const sources = [
  ['driver', 'hero-a-driving-D3sXkwzZ.glb', [512]],
  ['standing', 'hero-a-standing-7pv3jPFY.glb', [384]],
  ['birthday-star-6', 'karts/birthday-star-6.glb', [1024]],
  ['moto', 'moto-kart-BLIZQSe2.glb', [512, 768]],
  ['turtle', 'turtle-kart-DgCjxX0k.glb', [768]],
  ['frag_common', 'frag-car-common-01-D7R-vU1J.glb', [1024]],
  ['frag_rare', 'frag-car-rare-01-D0r3sz47.glb', [512, 1024]],
];

async function pack([id, source, sizes]) {
  const original = fs.readFileSync(path.join(root, source));
  const length = original.readUInt32LE(12);
  const doc = JSON.parse(original.toString('utf8', 20, length + 20));
  const data = original.subarray(length + 28);
  const accessors = doc.accessors, views = doc.bufferViews;
  doc.accessors = [];
  doc.bufferViews = [];
  const chunks = [];
  let bytes = 0, decoded = 0, triangles = 0;
  function read(i) {
    const v = views[i], start = v.byteOffset || 0;
    assert(!v.byteStride);
    return data.subarray(start, start + v.byteLength);
  }
  function input(i) {
    const a = accessors[i], b = read(a.bufferView);
    assert(!a.byteOffset && !a.normalized);
    const ArrayType = {5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array}[a.componentType];
    // The source rocket model has unaligned buffer views.
    return new ArrayType(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  }
  function append(b) {
    const view = {buffer: 0, byteOffset: bytes, byteLength: b.length};
    bytes += pad(b.length);
    chunks.push(b, Buffer.alloc(pad(b.length) - b.length));
    return view;
  }
  function encoded(values, accessor, indices = false) {
    const stride = values.byteLength / accessor.count;
    const mode = indices ? 'TRIANGLES' : 'ATTRIBUTES';
    const buffer = new Uint8Array(values.buffer);
    const compressed = encoder.encodeGltfBuffer(buffer, accessor.count, stride, mode);
    const ext = {...append(compressed), mode, count: accessor.count, byteStride: stride, filter: 'NONE'};
    const view = {buffer: 1, byteOffset: decoded, byteLength: buffer.length,
      target: indices ? 34963 : 34962, extensions: {[meshopt]: ext}};
    if (!indices) view.byteStride = stride;
    decoded += pad(buffer.length);
    accessor.bufferView = doc.bufferViews.push(view) - 1;
    return doc.accessors.push(accessor) - 1;
  }

  for (const [meshIndex, mesh] of doc.meshes.entries()) {
    let extent = 1;
    for (const part of mesh.primitives) {
      const pos = accessors[part.attributes.POSITION];
      extent = Math.max(extent, ...pos.min.map(Math.abs), ...pos.max.map(Math.abs));
    }
    // Keep parent nodes, child wheel mounts, and non-uniform source transforms.
    // Only the mesh is quantized; put its decompression scale on a leaf.
    if (extent > 1) {
      for (const parent of doc.nodes.filter(n => n.mesh === meshIndex)) {
        delete parent.mesh;
        const child = doc.nodes.push({mesh: meshIndex, scale: [extent,extent,extent]}) - 1;
        (parent.children ??= []).push(child);
      }
    }
    for (const part of mesh.primitives) {
      const attrs = part.attributes;
      let idx = Uint32Array.from(input(part.indices));
      if (id === 'birthday-star-6') {
        // The 311k-triangle birthday body is the only high-poly source.
        // Weight UVs to retain stars, painted pinstripes and panel seams.
        const [result, error] = simplifier.simplifyWithAttributes(idx, input(attrs.POSITION), 3,
          input(attrs.TEXCOORD_0), 2, [1,1], null, 54000 * 3, .0025);
        assert(error <= .0025 && result.length > 0);
        idx = result;
      }
      triangles += idx.length / 3;
      const [remap, count] = encoder.reorderMesh(idx, true, true);
      const small = count < 65535;
      part.indices = encoded(small ? Uint16Array.from(idx) : idx,
        {type:'SCALAR', componentType:small ? 5123 : 5125, count:idx.length}, true);
      for (const [key, a] of Object.entries(attrs)) {
        const src = input(a), pos = key === 'POSITION', uv = key === 'TEXCOORD_0';
        assert(pos || uv || key === 'NORMAL');
        const size = uv ? 2 : 3, stride = uv ? 2 : 4;
        const packed = pos ? new Int16Array(count*4) : uv ? new Uint16Array(count*2) : new Int8Array(count*4);
        const min = Array(size).fill(Infinity), max = Array(size).fill(-Infinity);
        for (let i=0; i<accessors[a].count; i++) {
          const j = remap[i];
          if (!(j < count)) continue;
          for (let c=0; c<size; c++) {
            const v = src[size*i+c] / (pos ? extent : 1);
            assert(v >= (uv ? -.0001 : -1.0001) && v <= 1.0001, id + ' ' + key + ': ' + v);
            const value = Math.round(Math.min(1,Math.max(uv ? 0 : -1,v)) * (pos ? 32767 : uv ? 65535 : 127));
            packed[stride*j+c] = value;
            min[c] = Math.min(min[c],value);
            max[c] = Math.max(max[c],value);
          }
        }
        const info = {type:uv ? 'VEC2' : 'VEC3', componentType:pos ? 5122 : uv ? 5123 : 5120, count, normalized:true};
        if (pos) Object.assign(info,{min,max});
        attrs[key] = encoded(packed,info);
      }
    }
  }
  for (const [i,img] of doc.images.entries()) {
    const texture = await sharp(read(img.bufferView))
      .resize({width:sizes[i], height:sizes[i], fit:'inside', withoutEnlargement:true})
      .removeAlpha().jpeg({quality:86, chromaSubsampling:'4:4:4',mozjpeg:true}).toBuffer();
    img.mimeType = 'image/jpeg';
    img.bufferView = doc.bufferViews.push(append(texture)) - 1;
  }
  doc.buffers = [{byteLength:bytes},{byteLength:decoded,extensions:{[meshopt]:{fallback:true}}}];
  for (const field of ['extensionsUsed','extensionsRequired']) {
    doc[field] = [...new Set([...(doc[field] || []),meshopt,'KHR_mesh_quantization'])];
  }
  const meta = Buffer.from(JSON.stringify(doc)), info = Buffer.alloc(pad(meta.length),32);
  meta.copy(info);
  const header = Buffer.alloc(20);
  header.write('glTF'); header.writeUInt32LE(2,4); header.writeUInt32LE(28+info.length+bytes,8);
  header.writeUInt32LE(info.length,12); header.write('JSON',16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(bytes); bin.write('BIN',4);
  const out = Buffer.concat([header,info,bin,...chunks]);
  assert.equal(out.length, header.readUInt32LE(8));
  assert(out.length < original.length);
  fs.writeFileSync(path.join(root,'garage',id+'.glb'),out);
  console.log(id, original.length, '->', out.length, triangles, 'triangles');
}

(async () => {
  await Promise.all([encoder.ready, simplifier.ready]);
  for (const spec of sources) await pack(spec);
})().catch(e => { console.error(e); process.exitCode=1; });
