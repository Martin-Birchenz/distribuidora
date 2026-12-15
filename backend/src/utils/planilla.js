/**
 * Lectura y escritura de planillas para la importación de catálogo.
 *
 * Reemplaza a `xlsx` (SheetJS 0.18.5), que tiene vulnerabilidades sin parche en npm.
 * - .xlsx: read-excel-file (sin vulnerabilidades conocidas).
 * - .csv: lector propio (separador `;`, `,` o tabulación; comillas; UTF-8 o Windows-1252).
 * - .xls (Excel 97-2003): no se soporta; se pide guardarlo como .xlsx.
 * - Plantilla de descarga: .xlsx mínimo armado con fflate.
 */
const { default: readXlsxFile } = require("read-excel-file/node");
const { zipSync, strToU8 } = require("fflate");

function errorDeArchivo(mensaje) {
  const err = new Error(mensaje);
  err.statusCode = 400;
  return err;
}

function tipoDeArchivo(buffer, nombre = "") {
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) return "xlsx"; // "PK" (zip)
  if (buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
    return "xls";
  }
  if (/\.csv$/i.test(nombre) || /\.txt$/i.test(nombre)) return "csv";
  return "desconocido";
}

/** UTF-8 si es válido; si no, Windows-1252 (lo que guarda Excel en Windows en español). */
function decodificarTexto(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

function detectarSeparador(primeraLinea) {
  const cuenta = (c) => {
    let n = 0;
    let enComillas = false;
    for (const ch of primeraLinea) {
      if (ch === '"') enComillas = !enComillas;
      else if (ch === c && !enComillas) n++;
    }
    return n;
  };
  const candidatos = [";", ",", "\t"].map((c) => [c, cuenta(c)]);
  candidatos.sort((a, b) => b[1] - a[1]);
  return candidatos[0][1] > 0 ? candidatos[0][0] : ";";
}

/** CSV → filas (arrays de texto). Soporta comillas, comillas dobles escapadas y saltos dentro de comillas. */
function parsearCsv(texto) {
  const finPrimera = texto.search(/\r?\n/);
  const sep = detectarSeparador(finPrimera === -1 ? texto : texto.slice(0, finPrimera));
  const filas = [];
  let fila = [];
  let celda = "";
  let enComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (enComillas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          celda += '"';
          i++;
        } else {
          enComillas = false;
        }
      } else {
        celda += ch;
      }
    } else if (ch === '"' && celda === "") {
      enComillas = true;
    } else if (ch === sep) {
      fila.push(celda);
      celda = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else {
      celda += ch;
    }
  }
  if (celda !== "" || fila.length > 0) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas;
}

const filaVacia = (fila) => !fila || fila.every((v) => v === null || v === undefined || String(v).trim() === "");

/**
 * Filas (arrays) → objetos con los títulos de la primera fila no vacía.
 * Cada objeto lleva `__rowNum__` con el número de fila de la planilla menos uno
 * (igual que hacía SheetJS), para informar errores por fila.
 */
function filasAObjetos(filas) {
  const iTitulos = filas.findIndex((f) => !filaVacia(f));
  if (iTitulos === -1) return [];
  const titulos = filas[iTitulos].map((t) => (t === null || t === undefined ? "" : String(t).trim()));
  const objetos = [];
  for (let i = iTitulos + 1; i < filas.length; i++) {
    const fila = filas[i];
    if (filaVacia(fila)) continue;
    const obj = {};
    titulos.forEach((t, c) => {
      if (!t || t in obj) return; // columnas sin título o repetidas: se ignoran
      const v = fila[c];
      obj[t] = v === null || v === undefined ? "" : v;
    });
    Object.defineProperty(obj, "__rowNum__", { value: i, enumerable: false });
    objetos.push(obj);
  }
  return objetos;
}

/**
 * Lee la planilla y devuelve las hojas como listas de objetos, en orden.
 * @returns {Promise<Array<{ hoja: string, filas: object[] }>>}
 */
/**
 * Lee la planilla y devuelve las filas tal cual (arrays), por hoja.
 * Sirve para archivos con renglones de encabezado antes de los títulos (extractos bancarios).
 * @returns {Promise<Array<{ hoja: string, filas: any[][] }>>}
 */
async function leerFilas(buffer, nombreArchivo = "") {
  const tipo = tipoDeArchivo(buffer, nombreArchivo);
  if (tipo === "xls") {
    throw errorDeArchivo(
      "Los archivos .xls (Excel 97-2003) no se pueden importar. Abrilo en Excel y guardalo como .xlsx (Archivo > Guardar como).",
    );
  }
  if (tipo === "csv") {
    return [{ hoja: "CSV", filas: parsearCsv(decodificarTexto(buffer)) }];
  }
  if (tipo !== "xlsx") {
    throw errorDeArchivo("No pudimos leer el archivo. Subí un Excel .xlsx o un .csv válido.");
  }
  try {
    const hojas = await readXlsxFile(buffer, { trim: false });
    return hojas.map((h) => ({ hoja: h.sheet, filas: h.data }));
  } catch {
    throw errorDeArchivo("No pudimos leer el archivo. Subí un Excel .xlsx o un .csv válido.");
  }
}

/**
 * Lee la planilla y devuelve las hojas como listas de objetos, en orden.
 * @returns {Promise<Array<{ hoja: string, filas: object[] }>>}
 */
async function leerPlanilla(buffer, nombreArchivo = "") {
  const hojas = await leerFilas(buffer, nombreArchivo);
  return hojas.map((h) => ({ hoja: h.hoja, filas: filasAObjetos(h.filas) }));
}

// ── Escritura: .xlsx mínimo (una hoja, encabezado en negrita) ──

const escaparXml = (v) =>
  String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // caracteres de control no válidos en XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function columnaLetra(n) {
  let s = "";
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function celdaXml(valor, ref, estilo) {
  const s = estilo ? ` s="${estilo}"` : "";
  if (typeof valor === "number" && Number.isFinite(valor)) return `<c r="${ref}"${s}><v>${valor}</v></c>`;
  if (valor === null || valor === undefined || valor === "") return "";
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`;
}

/** Arma un .xlsx con una hoja a partir de una lista de objetos (las claves del primero son los títulos). */
function escribirXlsx(objetos, nombreHoja = "Hoja1") {
  const titulos = Object.keys(objetos[0] || {});
  const filas = [titulos, ...objetos.map((o) => titulos.map((t) => o[t]))];
  const filasXml = filas
    .map(
      (fila, r) =>
        `<row r="${r + 1}">${fila.map((v, c) => celdaXml(v, `${columnaLetra(c)}${r + 1}`, r === 0 ? 1 : 0)).join("")}</row>`,
    )
    .join("");
  const anchos = titulos
    .map((t, c) => {
      const largo = Math.max(...filas.map((f) => String(f[c] ?? "").length), 8);
      return `<col min="${c + 1}" max="${c + 1}" width="${Math.min(largo + 2, 45)}" customWidth="1"/>`;
    })
    .join("");
  const hoja = escaparXml(nombreHoja).slice(0, 31);

  const archivos = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${hoja}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${anchos ? `<cols>${anchos}</cols>` : ""}<sheetData>${filasXml}</sheetData></worksheet>`,
  };
  const entradas = Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, strToU8(v)]));
  return Buffer.from(zipSync(entradas, { level: 6 }));
}

module.exports = { leerPlanilla, leerFilas, escribirXlsx, parsearCsv, filasAObjetos, decodificarTexto };
