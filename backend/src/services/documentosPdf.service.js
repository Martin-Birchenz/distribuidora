const pool = require("../config/db");
const { hoyAR, deAR } = require("../utils/fechas");
const {
  crearDocumento,
  encabezado,
  bloqueDatos,
  tabla,
  dobleRaya,
  pies,
  COLOR,
  importe,
  pesos,
  fecha,
  fechaHora,
} = require("../utils/pdf");
const { importeEnLetras } = require("../utils/numeroALetras");
const { fechaValida } = require("../utils/paginacion");

const CONDICION = {
  CONTADO_ENTREGA: "Contado contra entrega",
  CUENTA_CORRIENTE: "Cuenta corriente",
  TRANSFERENCIA: "Transferencia",
};
const METODO = { EFECTIVO: "Efectivo", TRANSFERENCIA: "Transferencia", CHEQUE: "Cheque", OTRO: "Otro" };
const ESTADO = {
  PENDIENTE_APROBACION: "Pendiente de aprobación",
  CONFIRMADO: "Confirmado",
  EN_PREPARACION: "En preparación",
  DESPACHADO: "Despachado",
  ENTREGADO: "Entregado",
  CANCELADO: "Anulado",
};

function noEncontrado(msg) {
  const err = new Error(msg);
  err.statusCode = 404;
  return err;
}

const numeroRecibo = (id) => `R-${String(id).padStart(6, "0")}`;

class DocumentosPdfService {
  async distribuidora(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT d.razon_social, d.nombre_fantasia, d.cuit,
              s.whatsapp_pedidos, s.bank_alias, s.bank_cbu, s.bank_titular
       FROM distribuidoras d
       LEFT JOIN distribuidora_settings s ON d.id = s.distribuidora_id
       WHERE d.id = ? LIMIT 1`,
      [distribuidoraId],
    );
    if (rows.length === 0) throw noEncontrado("Distribuidora no encontrada");
    return rows[0];
  }

  // ─────────────────────────── Remito ───────────────────────────

  async datosRemito(distribuidoraId, pedidoId) {
    const [pedRows] = await pool.query(
      `SELECT p.*,
              COALESCE(c.nombre_fantasia, p.guest_nombre) AS cliente_nombre,
              c.razon_social AS cliente_razon_social,
              c.cuit AS cliente_cuit,
              COALESCE(c.direccion, p.guest_direccion) AS cliente_direccion,
              COALESCE(c.telefono, p.guest_telefono) AS cliente_telefono,
              c.zona_reparto,
              u.full_name AS preventista_nombre
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       LEFT JOIN users u ON p.preventista_id = u.id
       WHERE p.id = ? AND p.distribuidora_id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
      [pedidoId, distribuidoraId],
    );
    if (pedRows.length === 0) throw noEncontrado("Pedido no encontrado");
    const conPromos = await require("./promociones.service").habilitadas();
    const [items] = await pool.query(
      `SELECT sku_snapshot, nombre_snapshot, unidad_snapshot, cantidad, precio_unitario, subtotal${conPromos ? ", promo_texto" : ""}
       FROM pedido_items WHERE pedido_id = ? ORDER BY id ASC`,
      [pedidoId],
    );
    return { pedido: pedRows[0], items };
  }

  async remito(distribuidoraId, pedidoId, formato = "a4") {
    const dist = await this.distribuidora(distribuidoraId);
    const { pedido, items } = await this.datosRemito(distribuidoraId, pedidoId);
    return formato === "ticket" ? this.remitoTicket(dist, pedido, items) : this.remitoA4(dist, pedido, items);
  }

  async remitoA4(dist, pedido, items) {
    const { doc, terminar } = crearDocumento();
    const anulado = pedido.estado === "CANCELADO";
    let y = encabezado(doc, {
      dist,
      titulo: "Remito",
      numero: pedido.numero_pedido,
      lineas: [`Fecha ${fechaHora(pedido.created_at)}`, `Estado: ${ESTADO[pedido.estado] || pedido.estado}`],
    });

    y = bloqueDatos(doc, y, [
      ["Comercio", pedido.cliente_nombre],
      ["CUIT", pedido.cliente_cuit],
      ["Dirección", pedido.cliente_direccion],
      ["Zona de reparto", pedido.zona_reparto],
      ["Condición de pago", CONDICION[pedido.condicion_pago] || pedido.condicion_pago],
      ["Preventista", pedido.preventista_nombre],
      ["Camión", pedido.camion_asignado],
      ["Teléfono", pedido.cliente_telefono],
    ]);
    y += 4;

    const bultos = items.reduce((a, it) => a + Number(it.cantidad), 0);
    y = tabla(
      doc,
      y,
      [
        { titulo: "Código", ancho: 64, cifra: true, clave: "sku_snapshot" },
        { titulo: "Artículo", valor: (it) => (it.promo_texto ? `${it.nombre_snapshot} (${it.promo_texto})` : it.nombre_snapshot) },
        { titulo: "Unidad", ancho: 74, clave: "unidad_snapshot" },
        { titulo: "Cant.", ancho: 40, alinear: "right", cifra: true, clave: "cantidad" },
        { titulo: "P. unit.", ancho: 74, alinear: "right", cifra: true, valor: (it) => importe(it.precio_unitario) },
        { titulo: "Importe", ancho: 82, alinear: "right", cifra: true, valor: (it) => importe(it.subtotal) },
      ],
      items,
      { totales: [null, `${items.length} artículos`, null, bultos, null, importe(pedido.total)] },
    );

    doc.font("Titulo").fontSize(13).fillColor(COLOR.tinta);
    doc.text(`TOTAL ${pesos(pedido.total)}`, doc.page.margins.left, y + 2, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: "right",
    });
    y = doc.y + 8;

    if (pedido.notas) {
      doc.font("TextoItalica").fontSize(8.5).fillColor(COLOR.suave).text(`Observaciones: ${pedido.notas}`, doc.page.margins.left, y, {
        width: 400,
      });
      y = doc.y + 6;
    }

    if (anulado) {
      doc.save().rotate(-28, { origin: [300, 420] }).font("Titulo").fontSize(80).fillColor(COLOR.senal).opacity(0.18);
      doc.text("ANULADO", 80, 380, { width: 440, align: "center", lineBreak: false });
      doc.restore();
    }

    // Firmas, al pie de la última página
    const limite = doc.page.height - doc.page.margins.bottom - 20;
    let yFirma = Math.max(y + 50, limite - 30);
    if (yFirma > limite) {
      doc.addPage();
      yFirma = doc.page.margins.top + 60;
    }
    const izq = doc.page.margins.left;
    doc.save().strokeColor(COLOR.suave).lineWidth(0.6);
    doc.moveTo(izq + 10, yFirma).lineTo(izq + 200, yFirma).stroke();
    doc.moveTo(izq + 315, yFirma).lineTo(izq + 505, yFirma).stroke();
    doc.restore();
    doc.font("Texto").fontSize(7.5).fillColor(COLOR.suave);
    doc.text("Recibí conforme · firma y aclaración", izq + 10, yFirma + 4, { width: 190, align: "center" });
    doc.text("Entregó · chofer / repartidor", izq + 315, yFirma + 4, { width: 190, align: "center" });

    pies(doc, `Remito ${pedido.numero_pedido}`);
    return terminar();
  }

  /** Presupuesto en A4 (migración 016). */
  async presupuesto(distribuidoraId, presupuestoId) {
    const dist = await this.distribuidora(distribuidoraId);
    const p = await require("./presupuestos.service").obtener(distribuidoraId, presupuestoId);
    const { doc, terminar } = crearDocumento();
    const [a, m, d] = p.vence_el.split("-");
    let y = encabezado(doc, {
      dist,
      titulo: "Presupuesto",
      numero: p.numero_texto,
      lineas: [`Fecha ${fecha(p.fecha)}`, `Válido hasta el ${d}/${m}/${a}`],
    });
    y = bloqueDatos(doc, y, [
      ["Cliente", p.cliente],
      ["CUIT", p.cliente_cuit],
      ["Dirección", p.cliente_direccion],
      ["Teléfono", p.telefono],
      ["Referencia", p.referencia],
      ["Vendedor", p.creado_por_nombre],
    ]);
    y += 4;
    const conDescuento = p.items.some((i) => i.descuento_pct > 0);
    y = tabla(
      doc,
      y,
      [
        { titulo: "Código", ancho: 64, cifra: true, clave: "sku" },
        { titulo: "Artículo", valor: (it) => (it.promo_texto ? `${it.nombre} (${it.promo_texto})` : it.nombre) },
        { titulo: "Unidad", ancho: 62, clave: "unidad" },
        { titulo: "Cant.", ancho: 38, alinear: "right", cifra: true, clave: "cantidad" },
        ...(conDescuento
          ? [{ titulo: "Desc.", ancho: 38, alinear: "right", cifra: true, valor: (it) => (it.descuento_pct ? `${Number(it.descuento_pct).toLocaleString("es-AR")}%` : "") }]
          : []),
        { titulo: "P. unit.", ancho: 70, alinear: "right", cifra: true, valor: (it) => importe(it.precio_unitario) },
        { titulo: "Importe", ancho: 80, alinear: "right", cifra: true, valor: (it) => importe(it.subtotal) },
      ],
      p.items,
      {
        totales: [null, `${p.items.length} artículos`, null, p.items.reduce((s, it) => s + it.cantidad, 0), ...(conDescuento ? [null] : []), null, importe(p.total)],
      },
    );
    doc.font("Titulo").fontSize(13).fillColor(COLOR.tinta);
    doc.text(`TOTAL ${pesos(p.total)}`, doc.page.margins.left, y + 2, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: "right",
    });
    y = doc.y + 8;
    if (p.observaciones) {
      doc.font("TextoItalica").fontSize(8.5).fillColor(COLOR.suave).text(`Observaciones: ${p.observaciones}`, doc.page.margins.left, y, { width: 480 });
      y = doc.y + 6;
    }
    doc
      .font("Texto")
      .fontSize(8)
      .fillColor(COLOR.suave)
      .text(`Precios válidos hasta el ${d}/${m}/${a}, sujetos a disponibilidad de stock. Documento no válido como factura.`, doc.page.margins.left, y + 4, {
        width: 480,
      });
    if (["ANULADO", "NO_ACEPTADO"].includes(p.estado)) {
      doc.save().rotate(-28, { origin: [300, 420] }).font("Titulo").fontSize(66).fillColor(COLOR.senal).opacity(0.18);
      doc.text(p.estado === "ANULADO" ? "ANULADO" : "NO ACEPTADO", 60, 380, { width: 480, align: "center", lineBreak: false });
      doc.restore();
    }
    pies(doc, `Presupuesto ${p.numero_texto}`);
    return { buffer: await terminar(), numero: p.numero_texto };
  }

  async remitoTicket(dist, pedido, items) {
    // 80 mm ≈ 226 pt; el alto crece con la cantidad de artículos
    const alto = Math.max(360, 250 + items.length * 24 + (pedido.notas ? 40 : 0));
    const { doc, terminar } = crearDocumento({ size: [226, alto], margin: 12, bufferPages: false });
    const w = 202;
    const linea = () => {
      doc.moveDown(0.3);
      doc.save().strokeColor(COLOR.tinta).lineWidth(0.5).dash(2, { space: 2 }).moveTo(12, doc.y).lineTo(214, doc.y).stroke().undash().restore();
      doc.moveDown(0.4);
    };
    doc.font("Titulo").fontSize(12).fillColor("#000").text(String(dist.nombre_fantasia).toUpperCase(), 12, 12, { width: w, align: "center" });
    doc.font("Texto").fontSize(7.5);
    if (dist.cuit) doc.text(`CUIT ${dist.cuit}`, { width: w, align: "center" });
    if (dist.whatsapp_pedidos) doc.text(`WhatsApp ${dist.whatsapp_pedidos}`, { width: w, align: "center" });
    doc.font("TextoSemi").fontSize(7).text("X · DOCUMENTO NO VÁLIDO COMO FACTURA", { width: w, align: "center" });
    linea();
    doc.font("TextoBold").fontSize(9).text(`REMITO ${pedido.numero_pedido}`, { width: w });
    doc.font("Texto").fontSize(7.8);
    doc.text(`Fecha: ${fechaHora(pedido.created_at)}`, { width: w });
    doc.text(`Cliente: ${pedido.cliente_nombre}`, { width: w });
    if (pedido.cliente_direccion) doc.text(`Dirección: ${pedido.cliente_direccion}`, { width: w });
    if (pedido.zona_reparto) doc.text(`Zona: ${pedido.zona_reparto}`, { width: w });
    doc.text(`Pago: ${CONDICION[pedido.condicion_pago] || pedido.condicion_pago}`, { width: w });
    if (pedido.estado === "CANCELADO") doc.font("TextoBold").text("*** PEDIDO ANULADO ***", { width: w, align: "center" });
    linea();
    for (const it of items) {
      doc.font("TextoSemi").fontSize(8).text(`${it.cantidad} × ${it.nombre_snapshot}`, { width: w });
      const y = doc.y;
      doc.font("Cifra").fontSize(7.5).text(`${it.unidad_snapshot} · ${importe(it.precio_unitario)} c/u${it.promo_texto ? " · promo" : ""}`, 18, y, { width: 140 });
      doc.text(importe(it.subtotal), 12, y, { width: w, align: "right" });
      doc.moveDown(0.25);
    }
    linea();
    doc.font("TextoBold").fontSize(11).text(`TOTAL ${pesos(pedido.total)}`, 12, doc.y, { width: w, align: "right" });
    if (pedido.notas) {
      doc.moveDown(0.4);
      doc.font("TextoItalica").fontSize(7.5).text(`Obs.: ${pedido.notas}`, { width: w });
    }
    doc.moveDown(2.2);
    doc.font("Texto").fontSize(7.5).text("______________________________", { width: w, align: "center" });
    doc.text("Recibí conforme · firma y aclaración", { width: w, align: "center" });
    return terminar();
  }

  // ─────────────────────────── Recibo ───────────────────────────

  async recibo(distribuidoraId, movimientoId) {
    const dist = await this.distribuidora(distribuidoraId);
    const [rows] = await pool.query(
      `SELECT m.*, c.nombre_fantasia, c.razon_social AS cliente_razon_social, c.cuit AS cliente_cuit,
              c.direccion AS cliente_direccion, c.telefono AS cliente_telefono,
              p.numero_pedido, u.full_name AS registrado_por
       FROM cuenta_corriente_movimientos m
       JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
       LEFT JOIN pedidos p ON p.id = m.pedido_id
       LEFT JOIN users u ON u.id = m.registrado_por_user_id
       WHERE m.id = ? AND m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO'
       LIMIT 1`,
      [movimientoId, distribuidoraId],
    );
    if (rows.length === 0) throw noEncontrado("Recibo no encontrado");
    const m = rows[0];

    const { doc, terminar } = crearDocumento();
    const izq = doc.page.margins.left;
    const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    let y = encabezado(doc, {
      dist,
      titulo: "Recibo",
      numero: numeroRecibo(m.id),
      lineas: [`Fecha ${fechaHora(m.created_at)}`],
    });

    y = bloqueDatos(doc, y, [
      ["Recibimos de", m.nombre_fantasia],
      ["CUIT", m.cliente_cuit],
      ["Razón social", m.cliente_razon_social],
      ["Dirección", m.cliente_direccion],
    ]);

    // Importe destacado
    y += 6;
    doc.save().rect(izq, y, ancho, 62).fill(COLOR.zebra).restore();
    doc.save().rect(izq, y, 3, 62).fill(COLOR.indigo).restore();
    doc.font("TextoSemi").fontSize(7).fillColor(COLOR.suave).text("LA SUMA DE", izq + 14, y + 10, { characterSpacing: 0.4 });
    doc.font("Texto").fontSize(9.5).fillColor(COLOR.texto).text(importeEnLetras(m.monto), izq + 14, y + 22, { width: ancho - 190 });
    doc.font("CifraSemi").fontSize(18).fillColor(COLOR.tinta).text(pesos(m.monto), izq + ancho - 180, y + 20, { width: 168, align: "right" });
    y += 76;

    y = bloqueDatos(doc, y, [
      ["Forma de pago", METODO[m.metodo_pago] || m.metodo_pago],
      ["Referencia", m.referencia_comprobante],
      ["Aplicado a", m.numero_pedido ? `Pedido ${m.numero_pedido}` : "Cuenta corriente"],
      ["Recibió", m.registrado_por],
    ]);

    // Detalle de los cheques recibidos
    if (m.metodo_pago === "CHEQUE") {
      const cheques = await require("./cheques.service").deMovimiento(distribuidoraId, m.id);
      if (cheques.length) {
        y += 6;
        y = tabla(
          doc,
          y,
          [
            { titulo: "Cheque", clave: "tipo", ancho: 60 },
            { titulo: "Banco", clave: "banco" },
            { titulo: "Número", clave: "numero", ancho: 90 },
            { titulo: "Fecha de pago", clave: "fecha", ancho: 85 },
            { titulo: "Importe", ancho: 100, alinear: "right", cifra: true, clave: "importe" },
          ],
          cheques.map((c) => ({
            tipo: c.es_echeq ? "eCheq" : "Físico",
            banco: c.banco,
            numero: c.numero,
            fecha: fecha(`${c.fecha_pago}T12:00:00Z`),
            importe: importe(c.monto),
          })),
        );
      }
    }

    // Situación de la cuenta
    y += 6;
    y = tabla(
      doc,
      y,
      [
        { titulo: "Cuenta corriente", clave: "concepto" },
        { titulo: "Importe", ancho: 120, alinear: "right", cifra: true, clave: "importe" },
      ],
      [
        { concepto: "Saldo anterior", importe: importe(m.saldo_anterior) },
        { concepto: "Este pago", importe: `− ${importe(m.monto)}` },
      ],
      { totales: ["Saldo después del pago", importe(m.saldo_posterior)] },
    );
    if (Number(m.saldo_posterior) < 0) {
      doc.font("Texto").fontSize(8).fillColor(COLOR.suave).text("Saldo negativo: queda a favor del comercio.", izq, y, { width: ancho });
      y = doc.y;
    }
    if (m.observaciones && !/^Cobranza (EFECTIVO|TRANSFERENCIA|CHEQUE|OTRO)$/.test(m.observaciones)) {
      doc.font("TextoItalica").fontSize(8.5).fillColor(COLOR.suave).text(`Observaciones: ${m.observaciones}`, izq, y + 6, { width: ancho });
      y = doc.y;
    }

    const yFirma = Math.max(y + 70, 600);
    doc.save().strokeColor(COLOR.suave).lineWidth(0.6).moveTo(izq + ancho - 200, yFirma).lineTo(izq + ancho, yFirma).stroke().restore();
    doc.font("Texto").fontSize(7.5).fillColor(COLOR.suave).text(`Por ${dist.nombre_fantasia}`, izq + ancho - 200, yFirma + 4, {
      width: 200,
      align: "center",
    });

    pies(doc, `Recibo ${numeroRecibo(m.id)}`);
    return terminar();
  }

  // ─────────────────────── Estado de cuenta ───────────────────────

  async estadoCuenta(distribuidoraId, clienteId, { desde, hasta } = {}) {
    const dist = await this.distribuidora(distribuidoraId);
    const [cliRows] = await pool.query(
      `SELECT id, nombre_fantasia, razon_social, cuit, telefono, direccion, zona_reparto,
              credit_limit, current_balance
       FROM clientes_comercios
       WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL LIMIT 1`,
      [clienteId, distribuidoraId],
    );
    if (cliRows.length === 0) throw noEncontrado("Comercio cliente no encontrado");
    const cliente = cliRows[0];

    const hoy = new Date();
    const hasta_ = fechaValida(hasta) || hoyAR();
    const desde_ =
      fechaValida(desde) || new Date(Date.parse(`${hasta_}T00:00:00Z`) - 89 * 86400000).toISOString().slice(0, 10);

    const [movs] = await pool.query(
      `SELECT m.id, m.tipo, m.metodo_pago, m.monto, m.saldo_anterior, m.saldo_posterior,
              m.referencia_comprobante, m.observaciones, m.created_at, p.numero_pedido
       FROM cuenta_corriente_movimientos m
       LEFT JOIN pedidos p ON p.id = m.pedido_id
       WHERE m.distribuidora_id = ? AND m.cliente_comercio_id = ?
         AND m.created_at >= ${deAR("?")} AND m.created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}
       ORDER BY m.created_at ASC, m.id ASC`,
      [distribuidoraId, clienteId, `${desde_} 00:00:00`, `${hasta_} 00:00:00`],
    );

    let saldoInicial;
    if (movs.length > 0) {
      saldoInicial = Number(movs[0].saldo_anterior);
    } else {
      const [[previo]] = await pool.query(
        `SELECT saldo_posterior FROM cuenta_corriente_movimientos
         WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND created_at < ${deAR("?")}
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [distribuidoraId, clienteId, `${desde_} 00:00:00`],
      );
      saldoInicial = previo ? Number(previo.saldo_posterior) : Number(cliente.current_balance);
    }

    let debe = 0;
    let haber = 0;
    const filas = movs.map((m) => {
      let delta = Number(m.saldo_posterior) - Number(m.saldo_anterior);
      if (delta === 0) delta = m.tipo === "DEBITO_PEDIDO" ? Number(m.monto) : -Number(m.monto);
      if (delta > 0) debe += delta;
      else haber -= delta;
      return {
        fecha: fecha(m.created_at),
        comprobante:
          m.tipo === "CREDITO_PAGO" ? numeroRecibo(m.id) : m.numero_pedido || m.referencia_comprobante || `#${m.id}`,
        concepto: concepto(m),
        debe: delta > 0 ? importe(delta) : "",
        haber: delta < 0 ? importe(-delta) : "",
        saldo: importe(m.saldo_posterior),
      };
    });
    const saldoFinal = movs.length ? Number(movs[movs.length - 1].saldo_posterior) : saldoInicial;

    const { doc, terminar } = crearDocumento();
    const izq = doc.page.margins.left;
    const ancho = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    let y = encabezado(doc, {
      dist,
      titulo: "Estado de cuenta",
      numero: `${fecha(`${desde_}T12:00:00Z`)} al ${fecha(`${hasta_}T12:00:00Z`)}`,
      lineas: [`Emitido ${fechaHora(hoy)}`],
    });
    y = bloqueDatos(doc, y, [
      ["Comercio", cliente.nombre_fantasia],
      ["CUIT", cliente.cuit],
      ["Dirección", cliente.direccion],
      ["Razón social", cliente.razon_social],
    ]);

    // Resumen en tres cifras
    const cajas = [
      ["Saldo al inicio", saldoInicial],
      ["Movimientos del período", saldoFinal - saldoInicial],
      ["Saldo al cierre", saldoFinal],
    ];
    const ac = ancho / 3;
    cajas.forEach(([t, v], i) => {
      const x = izq + i * ac;
      doc.font("TextoSemi").fontSize(6.8).fillColor(COLOR.suave).text(t.toUpperCase(), x, y, { width: ac - 10, characterSpacing: 0.4 });
      doc.font(i === 2 ? "CifraSemi" : "Cifra").fontSize(i === 2 ? 15 : 12).fillColor(COLOR.tinta);
      doc.text(`${i === 1 && v > 0 ? "+ " : ""}${pesos(v)}`, x, y + 10, { width: ac - 10 });
    });
    y += 40;

    y = tabla(
      doc,
      y,
      [
        { titulo: "Fecha", ancho: 58, cifra: true, clave: "fecha" },
        { titulo: "Comprobante", ancho: 70, cifra: true, clave: "comprobante" },
        { titulo: "Concepto", clave: "concepto" },
        { titulo: "Debe", ancho: 72, alinear: "right", cifra: true, clave: "debe" },
        { titulo: "Haber", ancho: 72, alinear: "right", cifra: true, clave: "haber" },
        { titulo: "Saldo", ancho: 78, alinear: "right", cifra: true, clave: "saldo" },
      ],
      [
        { fecha: fecha(`${desde_}T12:00:00Z`), comprobante: "", concepto: "Saldo inicial", debe: "", haber: "", saldo: importe(saldoInicial) },
        ...filas,
      ],
      { totales: [null, null, `${filas.length} movimientos`, importe(debe), importe(haber), importe(saldoFinal)] },
    );

    if (filas.length === 0) {
      doc.font("Texto").fontSize(8.5).fillColor(COLOR.suave).text("Sin movimientos en el período.", izq, y, { width: ancho });
      y = doc.y + 4;
    }

    // Situación de crédito y datos para pagar
    const actual = Number(cliente.current_balance);
    const limite = Number(cliente.credit_limit);
    y += 10;
    const pares = [
      ["Saldo actual", pesos(actual)],
      ["Límite de crédito", limite > 0 ? pesos(limite) : "Sin límite asignado"],
    ];
    if (limite > 0) pares.push(["Crédito disponible", pesos(Math.max(0, limite - actual))]);
    if (dist.bank_alias || dist.bank_cbu) {
      pares.push(["Alias para transferir", dist.bank_alias]);
      pares.push(["CBU", dist.bank_cbu]);
      pares.push(["Titular", dist.bank_titular]);
    }
    if (y > doc.page.height - doc.page.margins.bottom - 120) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    dobleRaya(doc, izq, izq + ancho, y, COLOR.linea);
    y += 10;
    bloqueDatos(
      doc,
      y,
      pares.filter(([, v]) => v),
    );

    pies(doc, `Estado de cuenta · ${cliente.nombre_fantasia}`);
    return { buffer: await terminar(), cliente, desde: desde_, hasta: hasta_ };
  }
}

function concepto(m) {
  switch (m.tipo) {
    case "DEBITO_PEDIDO":
      return m.numero_pedido ? `Pedido ${m.numero_pedido}` : "Pedido";
    case "CREDITO_PAGO":
      return `Pago · ${METODO[m.metodo_pago] || "sin detalle"}${m.referencia_comprobante ? ` · ${m.referencia_comprobante}` : ""}`;
    case "NOTA_CREDITO_DEVOLUCION":
      return `Nota de crédito${m.numero_pedido ? ` · devolución ${m.numero_pedido}` : ""}`;
    default:
      return m.observaciones || "Ajuste";
  }
}

module.exports = new DocumentosPdfService();
module.exports.numeroRecibo = numeroRecibo;
