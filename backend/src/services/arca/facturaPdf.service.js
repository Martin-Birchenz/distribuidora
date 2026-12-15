const QRCode = require("qrcode");
const pool = require("../../config/db");
const { crearDocumento, dobleRaya, tabla, COLOR, importe } = require("../../utils/pdf");
const facturacion = require("./facturacion.service");

/**
 * PDF de la factura o nota de crédito con el formato de ARCA: letra y código, emisor y
 * receptor, detalle, totales, CAE, vencimiento y el código QR obligatorio (RG 4892).
 * Las de homologación salen marcadas "sin validez fiscal".
 */
const COND_EMISOR = { RESPONSABLE_INSCRIPTO: "IVA Responsable Inscripto", MONOTRIBUTO: "Responsable Monotributo", EXENTO: "IVA Exento" };
const fechaAR = (ymd) => (ymd ? `${String(ymd).slice(8, 10)}/${String(ymd).slice(5, 7)}/${String(ymd).slice(0, 4)}` : "-");
const cuitFmt = (c) => {
  const d = String(c || "").replace(/\D/g, "");
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d;
};

function urlQr(f, cuitEmisor) {
  const datos = {
    ver: 1,
    fecha: f.fecha,
    cuit: Number(String(cuitEmisor).replace(/\D/g, "")),
    ptoVta: Number(f.punto_venta),
    tipoCmp: Number(f.cbte_tipo),
    nroCmp: Number(f.numero),
    importe: Number(Number(f.total).toFixed(2)),
    moneda: "PES",
    ctz: 1,
    tipoDocRec: Number(f.receptor_doc_tipo),
    nroDocRec: Number(String(f.receptor_doc_nro || "0").replace(/\D/g, "") || 0),
    tipoCodAut: "E",
    codAut: Number(f.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString("base64")}`;
}

async function generar(distribuidoraId, facturaId) {
  const f = await facturacion.obtener(distribuidoraId, facturaId);
  const c = await facturacion.config(distribuidoraId);
  let asociada = null;
  if (f.asociada_id) asociada = await facturacion.obtener(distribuidoraId, f.asociada_id).catch(() => null);
  const [[ped]] = f.pedido_id ? await pool.query(`SELECT numero_pedido, condicion_pago FROM pedidos WHERE id = ?`, [f.pedido_id]) : [[null]];

  const { doc, terminar } = crearDocumento({ margin: 34, bufferPages: false });
  const izq = 34;
  const ancho = doc.page.width - 68;
  const der = izq + ancho;
  const top = 34;
  const discrimina = f.tipo.letra === "A";

  // Marco del encabezado con la letra al centro
  doc.save().lineWidth(1).strokeColor(COLOR.tinta).rect(izq, top, ancho, 128).stroke();
  doc.moveTo(izq + ancho / 2, top + 46).lineTo(izq + ancho / 2, top + 128).stroke().restore();
  const caja = 44;
  doc.save().lineWidth(1).rect(izq + ancho / 2 - caja / 2, top, caja, 46).fillAndStroke("#FFFFFF", COLOR.tinta).restore();
  doc.font("Titulo").fontSize(28).fillColor(COLOR.tinta).text(f.tipo.letra, izq + ancho / 2 - caja / 2, top + 4, { width: caja, align: "center" });
  doc.font("Texto").fontSize(6.5).text(`COD. ${f.tipo.cod}`, izq + ancho / 2 - caja / 2, top + 35, { width: caja, align: "center" });

  // Emisor (izquierda)
  const col = ancho / 2 - 34;
  doc.font("Titulo").fontSize(14).fillColor(COLOR.tinta).text(String(c.razon_social || "").toUpperCase(), izq + 10, top + 12, { width: col });
  let y = doc.y + 4;
  doc.font("Texto").fontSize(8).fillColor(COLOR.texto);
  for (const [k, v] of [
    ["Domicilio comercial", c.domicilio_fiscal],
    ["Condición frente al IVA", COND_EMISOR[c.condicion_iva]],
  ]) {
    if (!v) continue;
    doc.font("TextoSemi").text(`${k}: `, izq + 10, y, { continued: true, width: col }).font("Texto").text(v);
    y = doc.y + 1;
  }

  // Comprobante (derecha)
  const xd = izq + ancho / 2 + caja / 2 + 12;
  const wd = ancho / 2 - caja / 2 - 22;
  doc.font("Titulo").fontSize(15).text(f.tipo.nombre.toUpperCase(), xd, top + 10, { width: wd });
  doc.font("TextoSemi").fontSize(8.5);
  let yd = doc.y + 2;
  for (const [k, v] of [
    ["Punto de venta", String(f.punto_venta).padStart(5, "0")],
    ["Comp. Nro", String(f.numero).padStart(8, "0")],
    ["Fecha de emisión", fechaAR(f.fecha)],
    ["CUIT", cuitFmt(c.cuit)],
    ["Ingresos Brutos", c.ingresos_brutos],
    ["Inicio de actividades", c.inicio_actividades ? fechaAR(String(c.inicio_actividades instanceof Date ? c.inicio_actividades.toISOString() : c.inicio_actividades)) : null],
  ]) {
    if (!v) continue;
    doc.font("TextoSemi").fontSize(8).text(`${k}: `, xd, yd, { continued: true, width: wd }).font("Cifra").text(v);
    yd = doc.y + 1;
  }

  // Receptor
  y = top + 136;
  doc.save().lineWidth(0.8).strokeColor(COLOR.tinta).rect(izq, y, ancho, 50).stroke().restore();
  const rec = [
    [f.receptor_doc_tipo === 80 ? "CUIT" : "Doc.", f.receptor_doc_tipo === 80 ? cuitFmt(f.receptor_doc_nro) : "Consumidor final"],
    ["Apellido y nombre / Razón social", f.receptor_nombre],
    ["Condición frente al IVA", facturacion.COND_TEXTO[f.receptor_cond_iva]],
    ["Domicilio", f.receptor_domicilio],
    ["Condición de venta", ped?.condicion_pago === "CUENTA_CORRIENTE" ? "Cuenta corriente" : "Contado"],
    asociada ? ["Comprobante asociado", `${asociada.tipo.nombre} ${asociada.tipo.letra} ${asociada.numero_completo}`] : ped ? ["Pedido", ped.numero_pedido] : null,
  ].filter(Boolean);
  rec.forEach(([k, v], i) => {
    const x = izq + 8 + (i % 2) * (ancho / 2);
    const yy = y + 6 + Math.floor(i / 2) * 14;
    doc.font("TextoSemi").fontSize(7.5).fillColor(COLOR.texto).text(`${k}: `, x, yy, { continued: true, width: ancho / 2 - 16, lineBreak: false }).font("Texto").text(String(v || "-"), { lineBreak: false, ellipsis: true });
  });
  y += 60;

  // Detalle (en A se muestran precios sin IVA y la alícuota)
  const items = (f.items || []).map((it) => {
    const a = Number(it.alicuota ?? 21);
    const pu = discrimina ? Number(it.precio_unitario) / (1 + a / 100) : Number(it.precio_unitario);
    const st = discrimina ? Number(it.subtotal) / (1 + a / 100) : Number(it.subtotal);
    return { ...it, pu: importe(pu), st: importe(st), a: `${String(a).replace(".", ",")}%` };
  });
  const columnas = [
    { titulo: "Código", ancho: 62, cifra: true, clave: "sku" },
    { titulo: "Descripción", clave: "descripcion" },
    { titulo: "Cant.", ancho: 40, alinear: "right", cifra: true, clave: "cantidad" },
    { titulo: discrimina ? "P. unit. s/IVA" : "P. unitario", ancho: 78, alinear: "right", cifra: true, clave: "pu" },
  ];
  if (discrimina) columnas.push({ titulo: "IVA", ancho: 42, alinear: "right", cifra: true, clave: "a" });
  columnas.push({ titulo: discrimina ? "Subtotal s/IVA" : "Subtotal", ancho: 84, alinear: "right", cifra: true, clave: "st" });
  y = tabla(doc, y, columnas, items);

  // Totales
  y += 6;
  if (y > doc.page.height - 230) {
    doc.addPage();
    y = 40;
  }
  const filasTot = [];
  if (discrimina) {
    filasTot.push(["Importe neto gravado", f.neto]);
    for (const g of f.iva_detalle || []) filasTot.push([`IVA ${String(g.alicuota).replace(".", ",")}%`, g.importe]);
  }
  const xT = der - 240;
  for (const [k, v] of filasTot) {
    doc.font("Texto").fontSize(9).fillColor(COLOR.texto).text(k, xT, y, { width: 140 });
    doc.font("Cifra").text(importe(v), xT + 140, y, { width: 100, align: "right" });
    y += 14;
  }
  dobleRaya(doc, xT, der, y + 2);
  y += 10;
  doc.font("Titulo").fontSize(13).fillColor(COLOR.tinta).text("IMPORTE TOTAL", xT, y, { width: 130 });
  doc.font("CifraSemi").fontSize(13).text(`$ ${importe(f.total)}`, xT + 110, y, { width: 130, align: "right" });
  y += 22;
  if (f.tipo.letra === "B") {
    // Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)
    doc.font("Texto").fontSize(7.5).fillColor(COLOR.suave).text("Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)", izq, y, { width: ancho });
    doc.text(`IVA contenido: $ ${importe(f.iva)}`, izq, doc.y + 1, { width: ancho });
    y = doc.y + 6;
  }

  // Pie: QR + CAE
  const yP = Math.max(y + 10, doc.page.height - 150);
  const qr = await QRCode.toBuffer(urlQr(f, c.cuit), { errorCorrectionLevel: "M", margin: 1, width: 300 });
  doc.image(qr, izq, yP, { width: 92 });
  doc.font("TextoBold").fontSize(9.5).fillColor(COLOR.tinta).text("Comprobante autorizado por ARCA", izq + 104, yP + 6);
  doc.font("Texto").fontSize(9).fillColor(COLOR.texto);
  doc.text("CAE N°: ", izq + 104, yP + 24, { continued: true }).font("CifraSemi").text(f.cae);
  doc.font("Texto").text("Vencimiento del CAE: ", izq + 104, yP + 39, { continued: true }).font("CifraSemi").text(fechaAR(String(f.cae_vencimiento instanceof Date ? f.cae_vencimiento.toISOString() : f.cae_vencimiento)));
  doc.font("Texto").fontSize(7).fillColor(COLOR.suave).text("Esta factura puede verificarse escaneando el código QR.", izq + 104, yP + 58);

  if (f.ambiente !== "PROD") {
    doc.save().rotate(-30, { origin: [298, 420] }).font("Titulo").fontSize(34).fillColor(COLOR.senal).opacity(0.14);
    doc.text("HOMOLOGACIÓN · SIN VALIDEZ FISCAL", -100, 405, { width: 796, align: "center", lineBreak: false });
    doc.restore();
  }
  return { buffer: await terminar(), nombre: `${f.tipo.nombre.replace(" ", "-").toLowerCase()}-${f.tipo.letra}-${f.numero_completo}.pdf` };
}

module.exports = { generar, urlQr };
