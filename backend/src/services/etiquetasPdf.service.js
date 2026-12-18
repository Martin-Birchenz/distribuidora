const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { crearDocumento, COLOR, pesos } = require("../utils/pdf");
const { codificar } = require("../utils/barras");

/**
 * Etiquetas con código de barras en hoja A4 (para estantes del depósito, cajas o el salón).
 * Si el artículo no tiene código de barras se imprime su SKU, que el lector también encuentra.
 */
const LISTAS = { MINORISTA: "precio_minorista", MAYORISTA: "precio_mayorista", ESPECIAL: "precio_especial" };
const TAMANOS = {
  chica: { cols: 3, filas: 8 }, // 24 por hoja
  grande: { cols: 2, filas: 5 }, // 10 por hoja
};
const MAX_ETIQUETAS = 1000;

const filtroSchema = z.object({
  ids: z
    .union([z.string(), z.array(z.coerce.number())])
    .optional()
    .transform((v) => (v === undefined ? [] : (Array.isArray(v) ? v : v.split(",")).map(Number).filter((n) => Number.isInteger(n) && n > 0))),
  categoria_id: z.coerce.number().int().positive().optional(),
  precio: z.enum(["", "MINORISTA", "MAYORISTA", "ESPECIAL"]).default(""),
  copias: z.coerce.number().int().min(1).max(50).default(1),
  tam: z.enum(["chica", "grande"]).default("chica"),
});

function dibujarBarras(doc, bits, x, y, ancho, alto) {
  // Deja margen blanco a los costados (10 módulos por lado) para que el lector lo tome bien
  const modulo = Math.min(ancho / (bits.length + 20), 1.6);
  const total = modulo * bits.length;
  const cx = x + (ancho - total) / 2;
  doc.save().fillColor("#000000");
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === "1") {
      let j = i;
      while (j < bits.length && bits[j] === "1") j++;
      doc.rect(cx + i * modulo, y, (j - i) * modulo, alto).fill();
      i = j;
    } else i++;
  }
  doc.restore();
}

class EtiquetasPdfService {
  async generar(distribuidoraId, query) {
    const f = filtroSchema.parse(query || {});
    const conBarras = await existenTablas(["gastos"]);
    const where = ["distribuidora_id = ?", "deleted_at IS NULL", "is_active = 1"];
    const params = [distribuidoraId];
    if (f.ids.length) {
      where.push("id IN (?)");
      params.push(f.ids.slice(0, MAX_ETIQUETAS));
    }
    if (f.categoria_id) {
      where.push("categoria_id = ?");
      params.push(f.categoria_id);
    }
    const [productos] = await pool.query(
      `SELECT id, sku, nombre, marca, unidad_venta, precio_minorista, precio_mayorista, precio_especial${conBarras ? ", codigo_barras" : ""}
       FROM productos WHERE ${where.join(" AND ")} ORDER BY nombre LIMIT ${MAX_ETIQUETAS}`,
      params,
    );
    if (!productos.length) {
      const e = new Error("No hay artículos activos para imprimir");
      e.statusCode = 404;
      throw e;
    }
    const etiquetas = [];
    for (const p of productos) for (let c = 0; c < f.copias && etiquetas.length < MAX_ETIQUETAS; c++) etiquetas.push(p);

    const { doc, terminar } = crearDocumento({ margin: 0 });
    const { cols, filas } = TAMANOS[f.tam];
    const margenX = 18;
    const margenY = 24;
    const anchoE = (doc.page.width - margenX * 2) / cols;
    const altoE = (doc.page.height - margenY * 2) / filas;
    const pad = f.tam === "grande" ? 12 : 8;
    const porHoja = cols * filas;

    etiquetas.forEach((p, n) => {
      if (n > 0 && n % porHoja === 0) doc.addPage({ margin: 0 });
      const i = n % porHoja;
      const x = margenX + (i % cols) * anchoE;
      const y = margenY + Math.floor(i / cols) * altoE;
      const w = anchoE - pad * 2;

      // Guía de corte suave
      doc.save().lineWidth(0.4).strokeColor(COLOR.linea).dash(2, { space: 2 }).rect(x, y, anchoE, altoE).stroke().undash().restore();

      let cy = y + pad;
      doc.fillColor(COLOR.tinta).font("TextoBold").fontSize(f.tam === "grande" ? 12 : 8.5);
      doc.text(p.nombre, x + pad, cy, { width: w, height: f.tam === "grande" ? 32 : 22, ellipsis: true });
      cy += f.tam === "grande" ? 34 : 23;
      doc.fillColor(COLOR.suave).font("Cifra").fontSize(f.tam === "grande" ? 8.5 : 7);
      doc.text([p.sku, p.unidad_venta, p.marca].filter(Boolean).join(" · "), x + pad, cy, { width: w, lineBreak: false, ellipsis: true });
      cy += f.tam === "grande" ? 12 : 9;

      if (f.precio) {
        doc.fillColor(COLOR.tinta).font("CifraSemi").fontSize(f.tam === "grande" ? 20 : 12);
        doc.text(pesos(p[LISTAS[f.precio]]), x + pad, cy, { width: w, lineBreak: false });
        cy += f.tam === "grande" ? 28 : 17;
      }

      const codigo = (p.codigo_barras || "").trim() || p.sku;
      let barras;
      try {
        barras = codificar(codigo);
      } catch {
        barras = null;
      }
      const altoTexto = f.tam === "grande" ? 11 : 8;
      const altoBarras = Math.max(14, y + altoE - pad - altoTexto - cy);
      if (barras) dibujarBarras(doc, barras.bits, x + pad, cy, w, altoBarras);
      doc.fillColor(COLOR.tinta).font("Cifra").fontSize(f.tam === "grande" ? 9 : 7);
      doc.text(codigo, x + pad, cy + altoBarras + 1, { width: w, align: "center", lineBreak: false });
    });

    return { buffer: await terminar(), cantidad: etiquetas.length };
  }
}

module.exports = new EtiquetasPdfService();
module.exports._dibujarBarras = dibujarBarras;
