// Contact sheet: node tools/sheet.mjs out.png a.png b.png ... (tiles 512 px, 3 across)
import sharp from 'sharp';
const [out, ...files] = process.argv.slice(2);
const T = 512, cols = Math.min(3, files.length), rows = Math.ceil(files.length / cols);
const tiles = await Promise.all(files.map((f) => sharp(f).resize(T, T, { fit: 'cover' }).toBuffer()));
await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: '#000' } })
  .composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * T, top: Math.floor(i / cols) * T }))).png().toFile(out);
console.log('wrote', out);
