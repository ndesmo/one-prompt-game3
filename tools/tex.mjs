// Turns the generated source images into the small texture files the game ships.
//   node tools/tex.mjs  (sources are expected in .playwright-mcp/gen/)
import sharp from 'sharp';
const src = '.playwright-mcp/gen/', out = 'public/tex/';
const jobs = [
  // name, source, size, crop fraction (centre), greyscale
  ['rock.jpg', 'rock-12.png', 1024, 1, true],
  ['ground.jpg', 'ground-22.png', 1024, 1, true],
  ['hull.jpg', 'hull-41.png', 512, 0.7, true],
];
for (const [name, file, size, crop, grey] of jobs) {
  let img = sharp(src + file);
  const meta = await img.metadata();
  if (crop < 1) {
    const w = Math.round(meta.width * crop), o = Math.round((meta.width - w) / 2);
    img = img.extract({ left: o, top: o, width: w, height: w });
  }
  img = img.resize(size, size);
  if (grey) img = img.greyscale().normalise();
  await img.jpeg({ quality: 84 }).toFile(out + name);
  console.log('wrote', out + name);
}
