/**
 * Base común de los PDF (remito, recibo, estado de cuenta) con el estilo del sistema:
 * IBM Plex para el texto, cifras en monoespaciada, tablas tipo libro contable
 * (doble raya bajo el encabezado y el total) y la "X" de documento no fiscal.
 */
const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");

const DIR_FUENTES = path.join(__dirname, "..", "..", "assets", "fonts");
const FUENTES = {
  Texto: "ibm-plex-sans-latin-400-normal.woff",
  TextoSemi: "ibm-plex-sans-latin-600-normal.woff",
  TextoBold: "ibm-plex-sans-latin-700-normal.woff",
  TextoItalica: "ibm-plex-sans-latin-400-italic.woff",
  Cifra: "ibm-plex-mono-latin-400-normal.woff",
  CifraSemi: "ibm-plex-mono-latin-600-normal.woff",
  Titulo: "archivo-narrow-latin-700-normal.woff",
};
// Si faltan las fuentes (deploy incompleto), se usan las estándar del PDF
const RESPALDO = {
  Texto: "Helvetica",
  TextoSemi: "Helvetica-Bold",
  TextoBold: "Helvetica-Bold",
  TextoItalica: "Helvetica-Oblique",
  Cifra: "Courier",
  CifraSemi: "Courier-Bold",
  Titulo: "Helvetica-Bold",
};

let fuentesCache = null;
function cargarFuentes() {
  if (fuentesCache) return fuentesCache;
  fuentesCache = {};
  for (const [nombre, archivo] of Object.entries(FUENTES)) {
    try {
      fuentesCache[nombre] = fs.readFileSync(path.join(DIR_FUENTES, archivo));
    } catch {
      fuentesCache[nombre] = null;
    }
  }
  return fuentesCache;
}

const COLOR = {
  tinta: "#16191D",
  texto: "#1F2937",
  suave: "#5B6470",
  linea: "#B8BCC2",
  zebra: "#F3F3F1",
  indigo: "#1E3A8A",
  senal: "#F97316",
};

const moneda = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const importe = (v) => moneda.format(Number(v || 0));
const pesos = (v) => `$ ${importe(v)}`;
const ZONA = "America/Argentina/Buenos_Aires";
const fecha = (v) =>
  new Date(v).toLocaleDateString("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit", year: "numeric" });
const fechaHora = (v) =>
  new Date(v).toLocaleString("es-AR", {
    timeZone: ZONA,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Crea el documento y devuelve { doc, terminar } donde terminar() resuelve el Buffer. */
function crearDocumento(opciones = {}) {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, ...opciones });
  const fuentes = cargarFuentes();
  for (const [nombre, buf] of Object.entries(fuentes)) {
    if (buf) doc.registerFont(nombre, buf);
    else doc.registerFont(nombre, RESPALDO[nombre]);
  }
  const partes = [];
  const listo = new Promise((resolve, reject) => {
    doc.on("data", (c) => partes.push(c));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
  });
  return {
    doc,
    terminar: () => {
      doc.end();
      return listo;
    },
  };
}

/** Marca de Gestor Mayorista (bultos apilados), dibujada en vectores. */
function dibujarMarca(doc, x, y, tam = 12) {
  const k = tam / 64;
  doc.save();
  doc.roundedRect(x, y, 64 * k, 64 * k, 13 * k).fill(COLOR.tinta);
  const caja = (bx, by, color) => doc.roundedRect(x + bx * k, y + by * k, 12 * k, 11 * k, 1.2 * k).fill(color);
  [[11, 36], [26, 36], [26, 23], [41, 36], [41, 23]].forEach(([bx, by]) => caja(bx, by, "#EDEDEA"));
  caja(41, 10, COLOR.senal);
  doc.rect(x + 10 * k, y + 48.9 * k, 44 * k, 2.6 * k).fill("#EDEDEA");
  doc.rect(x + 10 * k, y + 53.6 * k, 44 * k, 1.6 * k).fill("#EDEDEA");
  doc.restore();
}

/**
 * Encabezado: datos de la distribuidora a la izquierda, la "X" al centro y el
 * tipo y número de documento a la derecha. Devuelve la Y donde sigue el contenido.
 */
function encabezado(doc, { dist, titulo, numero, lineas = [] }) {
  const izq = doc.page.margins.left;
  const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const der = izq + ancho;
  const top = doc.page.margins.top;
  const centro = izq + ancho / 2;

  doc.fillColor(COLOR.tinta).font("Titulo").fontSize(17);
  doc.text(String(dist.nombre_fantasia || "").toUpperCase(), izq, top, { width: ancho / 2 - 34, lineBreak: true });
  let y = doc.y + 2;
  doc.font("Texto").fontSize(8.5).fillColor(COLOR.suave);
  const datos = [
    dist.razon_social && dist.razon_social !== dist.nombre_fantasia ? dist.razon_social : null,
    dist.cuit ? `CUIT ${dist.cuit}` : null,
    dist.whatsapp_pedidos ? `WhatsApp ${dist.whatsapp_pedidos}` : null,
  ].filter(Boolean);
  for (const d of datos) {
    doc.text(d, izq, y, { width: ancho / 2 - 34 });
    y = doc.y;
  }

  // Caja con la X (documento no fiscal)
  const caja = 34;
  doc.lineWidth(1).strokeColor(COLOR.tinta).rect(centro - caja / 2, top, caja, caja).stroke();
  doc.font("Titulo").fontSize(22).fillColor(COLOR.tinta).text("X", centro - caja / 2, top + 6, { width: caja, align: "center" });
  doc.font("Texto").fontSize(5.6).fillColor(COLOR.suave);
  doc.text("DOCUMENTO NO VÁLIDO\nCOMO FACTURA", centro - 45, top + caja + 3, { width: 90, align: "center" });

  // Tipo y número
  const anchoDer = ancho / 2 - 34;
  doc.font("Titulo").fontSize(15).fillColor(COLOR.tinta).text(titulo.toUpperCase(), der - anchoDer, top, { width: anchoDer, align: "right" });
  doc.font("CifraSemi").fontSize(11).text(numero, der - anchoDer, doc.y + 1, { width: anchoDer, align: "right" });
  doc.font("Texto").fontSize(8.5).fillColor(COLOR.suave);
  for (const l of lineas) doc.text(l, der - anchoDer, doc.y + 1, { width: anchoDer, align: "right" });

  const fin = Math.max(y, doc.y, top + caja + 22) + 10;
  dobleRaya(doc, izq, der, fin);
  return fin + 12;
}

function dobleRaya(doc, x1, x2, y, color = COLOR.tinta) {
  doc.save().strokeColor(color).lineWidth(1.2).moveTo(x1, y).lineTo(x2, y).stroke();
  doc.lineWidth(0.6).moveTo(x1, y + 2.6).lineTo(x2, y + 2.6).stroke().restore();
}

/** Bloque de dos columnas "Etiqueta: valor". */
function bloqueDatos(doc, y, pares) {
  const izq = doc.page.margins.left;
  const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const col = ancho / 2;
  let yMax = y;
  pares.forEach(([etiqueta, valor], i) => {
    if (valor === null || valor === undefined || valor === "") return;
    const x = izq + (i % 2) * col;
    const yy = y + Math.floor(i / 2) * 26;
    doc.font("TextoSemi").fontSize(6.8).fillColor(COLOR.suave).text(etiqueta.toUpperCase(), x, yy, { width: col - 10, characterSpacing: 0.4 });
    doc.font("Texto").fontSize(9.5).fillColor(COLOR.texto).text(String(valor), x, yy + 9, { width: col - 10, height: 13, ellipsis: true });
    yMax = Math.max(yMax, yy + 24);
  });
  return yMax + 6;
}

/**
 * Tabla tipo libro. columnas: [{ titulo, ancho, alinear, cifra, clave | valor(fila) }]
 * Corta páginas repitiendo el encabezado. Devuelve la Y final.
 */
function tabla(doc, y, columnas, filas, { totales = null, alto = 17, tachar = () => false } = {}) {
  const izq = doc.page.margins.left;
  const anchoTotal = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const fijos = columnas.reduce((a, c) => a + (c.ancho || 0), 0);
  const flexibles = columnas.filter((c) => !c.ancho).length || 1;
  const anchos = columnas.map((c) => c.ancho || (anchoTotal - fijos) / flexibles);
  const limite = doc.page.height - doc.page.margins.bottom - 40;

  const xs = [];
  anchos.reduce((x, a) => (xs.push(x), x + a), izq);

  const cabecera = () => {
    doc.font("TextoSemi").fontSize(7).fillColor(COLOR.tinta);
    columnas.forEach((c, i) =>
      doc.text(c.titulo.toUpperCase(), xs[i] + 4, y, { width: anchos[i] - 8, align: c.alinear || "left", characterSpacing: 0.4 }),
    );
    y += 11;
    dobleRaya(doc, izq, izq + anchoTotal, y);
    y += 7;
  };
  cabecera();

  filas.forEach((fila, n) => {
    if (y + alto > limite) {
      doc.addPage();
      y = doc.page.margins.top;
      cabecera();
    }
    if (n % 2 === 1) doc.save().rect(izq, y - 3.5, anchoTotal, alto).fill(COLOR.zebra).restore();
    const tachada = tachar(fila);
    columnas.forEach((c, i) => {
      const v = c.valor ? c.valor(fila) : fila[c.clave];
      doc.font(c.cifra ? "Cifra" : "Texto").fontSize(c.cifra ? 8.3 : 8.8).fillColor(tachada ? COLOR.suave : COLOR.texto);
      doc.text(v === null || v === undefined ? "" : String(v), xs[i] + 4, y, {
        width: anchos[i] - 8,
        align: c.alinear || "left",
        height: alto - 4,
        ellipsis: true,
        lineBreak: false,
        strike: tachada,
      });
    });
    y += alto;
  });

  if (totales) {
    if (y + 26 > limite) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    y += 2;
    dobleRaya(doc, izq, izq + anchoTotal, y);
    y += 7;
    columnas.forEach((c, i) => {
      const v = totales[i];
      if (v === undefined || v === null) return;
      doc.font(c.cifra ? "CifraSemi" : "TextoSemi").fontSize(9).fillColor(COLOR.tinta);
      doc.text(String(v), xs[i] + 4, y, { width: anchos[i] - 8, align: c.alinear || "left", lineBreak: false });
    });
    y += 16;
  }
  return y;
}

/** Pie de todas las páginas: número de página y "Gestor Mayorista". */
function pies(doc, texto = "") {
  const rango = doc.bufferedPageRange();
  for (let i = rango.start; i < rango.start + rango.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - doc.page.margins.bottom + 14;
    const izq = doc.page.margins.left;
    const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    // Escribir dentro del margen inferior sin que pdfkit agregue páginas
    const margenAnterior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.save().strokeColor(COLOR.linea).lineWidth(0.5).moveTo(izq, y - 5).lineTo(izq + ancho, y - 5).stroke().restore();
    dibujarMarca(doc, izq, y, 9);
    doc.font("Texto").fontSize(7).fillColor(COLOR.suave);
    doc.text(`Emitido con Gestor Mayorista${texto ? ` · ${texto}` : ""}`, izq + 13, y + 1.5, { width: ancho - 100, lineBreak: false });
    doc.text(`Página ${i - rango.start + 1} de ${rango.count}`, izq + ancho - 90, y + 1.5, { width: 90, align: "right", lineBreak: false });
    doc.page.margins.bottom = margenAnterior;
  }
}

module.exports = {
  crearDocumento,
  encabezado,
  bloqueDatos,
  tabla,
  dobleRaya,
  pies,
  dibujarMarca,
  COLOR,
  importe,
  pesos,
  fecha,
  fechaHora,
  ZONA,
};
