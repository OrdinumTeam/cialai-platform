// SPDX-License-Identifier: Apache-2.0
// Recurso de versão dos executáveis Go do Windows. O Go não grava nome, empresa nem versão, e o
// arquivo aparece anônimo nas Propriedades, no Gerenciador de Tarefas e no Histórico de proteção do
// Windows. Aqui sai um objeto COFF `.syso` só com a seção `.rsrc`, que o linker do Go junta sozinho
// quando ele está na pasta do pacote com o sufixo do alvo.

const RT_VERSION = 16;
const LANGUAGE = 0x0409;
const CODE_PAGE = 0x04b0;
const MACHINE_AMD64 = 0x8664;
const REL_AMD64_ADDR32NB = 3;

const align4 = (length) => (length + 3) & ~3;
const wide = (text) => Buffer.from(`${text}\0`, 'utf16le');

// Bloco de VS_VERSIONINFO: tamanho, tamanho do valor, tipo, chave, valor e filhos, com cada parte
// alinhada em 4 bytes. O tamanho gravado não conta o alinhamento do fim.
function block(key, { value = Buffer.alloc(0), valueLength = value.length, text = false, children = [] } = {}) {
  const name = wide(key);
  const parts = [Buffer.alloc(6), name];
  let length = 6 + name.length;
  const push = (part) => {
    const padding = align4(length) - length;
    if (padding) parts.push(Buffer.alloc(padding));
    parts.push(part);
    length += padding + part.length;
  };
  if (value.length) push(value);
  for (const child of children) push(child);
  const out = Buffer.concat(parts);
  out.writeUInt16LE(length, 0);
  out.writeUInt16LE(valueLength, 2);
  out.writeUInt16LE(text ? 1 : 0, 4);
  return out;
}

// `0.9.0` ou `0.9.0-beta.1` viram quatro números de 16 bits; a etiqueta fica só no texto.
export function versionNumbers(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  if (!match) throw new Error(`Invalid version for the Windows resource: ${version}`);
  const numbers = [...match.slice(1).map(Number), 0];
  if (numbers.some((number) => number > 0xffff)) throw new Error(`Version out of range: ${version}`);
  return numbers;
}

export function versionInfo({ version, fileName, description, product, company, copyright }) {
  const [major, minor, patch, build] = versionNumbers(version);
  const fixed = Buffer.alloc(52);
  fixed.writeUInt32LE(0xfeef04bd, 0);
  fixed.writeUInt32LE(0x00010000, 4);
  for (const offset of [8, 16]) {
    fixed.writeUInt32LE(((major << 16) | minor) >>> 0, offset);
    fixed.writeUInt32LE(((patch << 16) | build) >>> 0, offset + 4);
  }
  fixed.writeUInt32LE(0x3f, 24);
  fixed.writeUInt32LE(0x00040004, 32); // VOS_NT_WINDOWS32
  fixed.writeUInt32LE(1, 36); // VFT_APP
  const strings = {
    CompanyName: company,
    FileDescription: description,
    FileVersion: version,
    InternalName: fileName.replace(/\.exe$/i, ''),
    LegalCopyright: copyright,
    OriginalFilename: fileName,
    ProductName: product,
    ProductVersion: version,
  };
  const translation = Buffer.alloc(4);
  translation.writeUInt16LE(LANGUAGE, 0);
  translation.writeUInt16LE(CODE_PAGE, 2);
  const table = `${LANGUAGE.toString(16).padStart(4, '0')}${CODE_PAGE.toString(16).padStart(4, '0')}`;
  return block('VS_VERSION_INFO', {
    value: fixed,
    children: [
      block('StringFileInfo', { text: true, children: [block(table, {
        text: true,
        // Em texto o tamanho do valor é em caracteres, com o nulo do fim.
        children: Object.entries(strings).map(([key, value]) => block(key, { text: true, value: wide(value), valueLength: value.length + 1 })),
      })] }),
      block('VarFileInfo', { text: true, children: [block('Translation', { value: translation })] }),
    ],
  });
}

export function versionSyso(info) {
  const data = versionInfo(info);
  // Três níveis de diretório com uma entrada cada, tipo, nome e idioma, e a entrada do dado.
  const DIRECTORY = 24;
  const dataEntry = DIRECTORY * 3;
  const dataStart = dataEntry + 16;
  const section = Buffer.alloc(align4(dataStart + data.length));
  [[RT_VERSION, (DIRECTORY | 0x80000000) >>> 0], [1, ((DIRECTORY * 2) | 0x80000000) >>> 0], [LANGUAGE, dataEntry]].forEach(([id, target], level) => {
    const at = level * DIRECTORY;
    section.writeUInt16LE(1, at + 14);
    section.writeUInt32LE(id, at + 16);
    section.writeUInt32LE(target, at + 20);
  });
  section.writeUInt32LE(dataStart, dataEntry);
  section.writeUInt32LE(data.length, dataEntry + 4);
  data.copy(section, dataStart);

  const header = Buffer.alloc(20 + 40);
  const relocations = header.length + section.length;
  const symbols = relocations + 10;
  header.writeUInt16LE(MACHINE_AMD64, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt32LE(symbols, 8);
  header.writeUInt32LE(1, 12);
  header.write('.rsrc', 20, 'latin1');
  header.writeUInt32LE(section.length, 20 + 16);
  header.writeUInt32LE(header.length, 20 + 20);
  header.writeUInt32LE(relocations, 20 + 24);
  header.writeUInt16LE(1, 20 + 32);
  header.writeUInt32LE(0x40000040, 20 + 36); // dados iniciados, só leitura

  // O endereço do dado só existe depois da ligação: o linker soma o início da seção.
  const relocation = Buffer.alloc(10);
  relocation.writeUInt32LE(dataEntry, 0);
  relocation.writeUInt16LE(REL_AMD64_ADDR32NB, 8);
  const symbol = Buffer.alloc(18);
  symbol.write('.rsrc', 0, 'latin1');
  symbol.writeInt16LE(1, 12);
  symbol.writeUInt8(3, 16);
  const strings = Buffer.alloc(4);
  strings.writeUInt32LE(4, 0);
  return Buffer.concat([header, section, relocation, symbol, strings]);
}

// Lê de volta os textos de um executável pronto. Serve para provar o build.
export function readVersionStrings(binary) {
  const start = binary.indexOf(wide('VS_VERSION_INFO').subarray(0, -2));
  if (start < 0) return null;
  const end = start - 6 + binary.readUInt16LE(start - 6);
  const found = {};
  for (const key of ['CompanyName', 'FileDescription', 'FileVersion', 'InternalName', 'LegalCopyright', 'OriginalFilename', 'ProductName', 'ProductVersion']) {
    const at = binary.indexOf(wide(key), start);
    if (at < 0 || at >= end) continue;
    const valueAt = at - 6 + align4(6 + wide(key).length);
    const length = binary.readUInt16LE(at - 4);
    found[key] = binary.toString('utf16le', valueAt, valueAt + (length - 1) * 2);
  }
  return found;
}
