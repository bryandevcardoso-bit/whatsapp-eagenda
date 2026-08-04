// Gera build/icon.ico (multi-resolução) a partir de build/icon.png.
// Rode após trocar o logo: `node scripts/make-icon.mjs`
import { Jimp } from 'jimp'
import pngToIco from 'png-to-ico'
import { writeFileSync } from 'fs'

const SRC = 'build/icon.png'
const OUT = 'build/icon.ico'
const SIZES = [256, 128, 64, 48, 32, 16]

const buffers = []
for (const size of SIZES) {
  const img = await Jimp.read(SRC)
  img.resize({ w: size, h: size })
  buffers.push(await img.getBuffer('image/png'))
}

const ico = await pngToIco(buffers)
writeFileSync(OUT, ico)
console.log(`${OUT} gerado: ${(ico.length / 1024).toFixed(1)} KB (${SIZES.join(', ')} px)`)
