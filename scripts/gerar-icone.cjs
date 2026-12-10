// Gera ui/icone.png (256x256): círculo verde-azulado com um sino branco.
// Usado na bandeja, nas janelas e no instalador.  Uso: node scripts/gerar-icone.cjs
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const T = 256;
const SS = 4;
const fundo = [13, 148, 136];
const branco = [255, 255, 255];
const amarelo = [251, 191, 36];

const circ = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const ret = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

function corEm(x, y) {
  if (!circ(x, y, 0.5, 0.5, 0.48)) return null;
  if (circ(x, y, 0.72, 0.3, 0.075)) return amarelo; // ponto de "novo aviso"
  if (circ(x, y, 0.5, 0.25, 0.035)) return branco; // alça
  // corpo do sino: cúpula + laterais que abrem até a borda
  if (circ(x, y, 0.5, 0.44, 0.17) && y <= 0.44) return branco;
  if (y > 0.44 && y <= 0.64) {
    const meia = 0.17 + ((y - 0.44) / 0.2) * 0.05;
    if (Math.abs(x - 0.5) <= meia) return branco;
  }
  if (ret(x, y, 0.25, 0.64, 0.75, 0.69)) return branco; // aba
  if (circ(x, y, 0.5, 0.74, 0.05) && y > 0.69) return branco; // badalo
  return fundo;
}

const linhas = [];
for (let py = 0; py < T; py++) {
  const linha = Buffer.alloc(1 + T * 4);
  for (let px = 0; px < T; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = corEm((px + (sx + 0.5) / SS) / T, (py + (sy + 0.5) / SS) / T);
      if (!c) continue;
      r += c[0]; g += c[1]; b += c[2]; a++;
    }
    const o = 1 + px * 4;
    if (a) {
      linha[o] = Math.round(r / a);
      linha[o + 1] = Math.round(g / a);
      linha[o + 2] = Math.round(b / a);
      linha[o + 3] = Math.round((255 * a) / (SS * SS));
    }
  }
  linhas.push(linha);
}

const tabela = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = tabela[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const bloco = (tipo, dados) => {
  const tam = Buffer.alloc(4);
  tam.writeUInt32BE(dados.length);
  const td = Buffer.concat([Buffer.from(tipo, "ascii"), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([tam, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(T, 0);
ihdr.writeUInt32BE(T, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloco("IHDR", ihdr),
  bloco("IDAT", zlib.deflateSync(Buffer.concat(linhas), { level: 9 })),
  bloco("IEND", Buffer.alloc(0)),
]);
const destino = path.join(__dirname, "..", "ui", "icone.png");
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, png);
console.log("Ícone gerado em", destino);
