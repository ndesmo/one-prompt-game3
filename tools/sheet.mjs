// Contact sheet: node tools/sheet.mjs out.png a.png b.png ... (tiles 768x432, 2 across)
import sharp from 'sharp';
const [out, ...files] = process.argv.slice(2);
const TW = 768, TH = 432, cols = Math.min(2, files.length), rows = Math.ceil(files.length / cols);
const tiles = await Promise.all(files.map((f) => sharp(f).resize(TW, TH, { fit: 'cover' }).toBuffer()));
await sharp({ create: { width: cols * TW, height: rows * TH, channels: 3, background: '#000' } })
  .composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * TW, top: Math.floor(i / cols) * TH }))).png().toFile(out);
console.log('wrote', out);
