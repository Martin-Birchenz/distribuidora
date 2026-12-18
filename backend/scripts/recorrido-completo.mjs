// Recorrido de punta a punta contra la API real (base MySQL o MariaDB de prueba, nunca la de producción).
// Uso: levantar el backend apuntando a una base vacía con schema.sql y todas las migraciones,
// cargar una distribuidora (id 1, slug "prueba") y los usuarios admin/lucia/raul/depo@prueba.com
// con clave "clave123", y correr: API_URL=http://localhost:4555/api/v1 node scripts/recorrido-completo.mjs
const B = process.env.API_URL || "http://localhost:4555/api/v1";
const resultados = [];
let fallas = 0;

async function llamar(metodo, ruta, { token, body, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let cuerpo;
  if (form) cuerpo = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    cuerpo = JSON.stringify(body);
  }
  const r = await fetch(B + ruta, { method: metodo, headers, body: cuerpo });
  if (raw) return { status: r.status, tipo: r.headers.get("content-type"), largo: (await r.arrayBuffer()).byteLength };
  let j = null;
  try {
    j = await r.json();
  } catch {
    /* sin json */
  }
  return { status: r.status, body: j };
}

async function paso(nombre, fn) {
  try {
    const r = await fn();
    resultados.push(`OK   ${nombre}${r ? ` → ${r}` : ""}`);
  } catch (e) {
    fallas++;
    resultados.push(`FALLA ${nombre}: ${e.message}`);
  }
}
const esperar = (res, codigos, que) => {
  if (!codigos.includes(res.status)) throw new Error(`${que || ""} HTTP ${res.status} ${JSON.stringify(res.body)?.slice(0, 300)}`);
  return res.body?.data;
};

const login = async (email) => esperar(await llamar("POST", "/auth/login", { body: { email, password: "clave123" } }), [200], "login").token;
const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const enDias = (n) => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

const admin = await login("admin@prueba.com");
const prev = await login("lucia@prueba.com");
const rep = await login("raul@prueba.com");
const depo = await login("depo@prueba.com");
const ctx = {};

await paso("categoría y artículos", async () => {
  const c = esperar(await llamar("POST", "/internal/categorias", { token: admin, body: { nombre: "Almacén" } }), [200, 201]);
  ctx.cat = c.id;
  for (const [sku, nombre, costo, may, stock, barras] of [
    ["Y1", "Yerba 1kg", 2000, 3000, 100, "7790001000011"],
    ["A1", "Arroz 1kg", 800, 1200, 200, null],
    ["C1", "Cerveza 1L x12", 9000, 14000, 50, null],
  ]) {
    const p = esperar(
      await llamar("POST", "/internal/productos", {
        token: admin,
        body: { sku, nombre, categoria_id: c.id, unidad_venta: "Bulto", costo_reposicion: costo, precio_mayorista: may, precio_minorista: may * 1.2, precio_especial: may * 0.95, stock_actual: stock, ...(barras ? { codigo_barras: barras } : {}) },
      }),
      [200, 201],
      sku,
    );
    ctx[sku] = p.id;
  }
  const b = esperar(await llamar("GET", "/internal/productos?q=7790001000011", { token: admin }), [200]);
  const lista = Array.isArray(b) ? b : b.items;
  if (lista.length !== 1 || lista[0].sku !== "Y1") throw new Error("búsqueda por código de barras");
  return "3 artículos, búsqueda por EAN";
});

await paso("editar artículo (código de barras repetido rechazado)", async () => {
  const r = await llamar("PATCH", `/internal/productos/${ctx.A1}`, { token: admin, body: { codigo_barras: "7790001000011" } });
  esperar(r, [409]);
  esperar(await llamar("PATCH", `/internal/productos/${ctx.A1}`, { token: admin, body: { nombre: "Arroz largo fino 1kg", codigo_barras: "7790002000028" } }), [200]);
});

await paso("comercios", async () => {
  for (const [n, z, cuit] of [
    ["La Esquina", "Centro", "20287654325"],
    ["El Sol", "Sur", "30714229801"],
  ]) {
    const c = esperar(await llamar("POST", "/internal/clientes", { token: admin, body: { nombre_fantasia: n, direccion: "Calle 123", zona_reparto: z, lista_precio_default: "MAYORISTA", credit_limit: 1000000, cuit } }), [200, 201], n);
    ctx[n] = c.id;
  }
});

await paso("promoción y bonificación", async () => {
  esperar(await llamar("POST", "/internal/promociones", { token: admin, body: { tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: ctx.Y1, porcentaje: 10, cantidad_minima: 10 } }), [201]);
  esperar(await llamar("PUT", `/internal/promociones/bonificaciones/${ctx["El Sol"]}`, { token: admin, body: { bonificacion_pct: 5 } }), [200]);
  const v = esperar(await llamar("GET", "/internal/promociones/vigentes", { token: prev }), [200]);
  if (v.promos.length !== 1) throw new Error("vigentes");
});

await paso("comisión del preventista", async () => {
  const me = esperar(await llamar("GET", "/internal/usuarios", { token: admin }), [200]);
  const lista = Array.isArray(me) ? me : me.items || me.usuarios;
  ctx.lucia = lista.find((u) => u.email === "lucia@prueba.com").id;
  esperar(await llamar("PUT", `/internal/comisiones/config/${ctx.lucia}`, { token: admin, body: { base: "VENTA", porcentaje: 3 } }), [200]);
});

await paso("envase y vínculo", async () => {
  const e = esperar(await llamar("POST", "/internal/deposito/envases", { token: admin, body: { nombre: "Cajón 1L", valor: 9000 } }), [201]);
  ctx.envase = e.id;
  esperar(await llamar("POST", `/internal/deposito/envases/${e.id}/productos`, { token: admin, body: { producto_id: ctx.C1, cantidad: 1 } }), [200]);
});

await paso("pedido del preventista con promo (12 yerbas al 10%)", async () => {
  const p = esperar(
    await llamar("POST", "/internal/pedidos", {
      token: prev,
      body: { cliente_comercio_id: ctx["La Esquina"], lista_aplicada: "MAYORISTA", condicion_pago: "CUENTA_CORRIENTE", items: [{ producto_id: ctx.Y1, cantidad: 12 }, { producto_id: ctx.C1, cantidad: 3 }] },
    }),
    [201],
  );
  ctx.ped1 = p.pedidoId;
  const det = esperar(await llamar("GET", `/internal/pedidos/${ctx.ped1}`, { token: admin }), [200]);
  const items = det.items;
  const y = items.find((i) => i.sku_snapshot === "Y1");
  if (Number(y.subtotal) !== 32400 || y.promo_texto !== "10% desde 10 u.") throw new Error(`promo mal aplicada ${JSON.stringify(y)}`);
  return `total ${det.total ?? det.pedido?.total}`;
});

await paso("pedido con bonificación del comercio (El Sol 5%)", async () => {
  const p = esperar(
    await llamar("POST", "/internal/pedidos", { token: admin, body: { cliente_comercio_id: ctx["El Sol"], lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", items: [{ producto_id: ctx.A1, cantidad: 10 }] } }),
    [201],
  );
  ctx.ped2 = p.pedidoId;
  if (Number(p.total) !== 11400) throw new Error(`total ${p.total}`);
});

await paso("remito PDF", async () => {
  const r = await llamar("GET", `/internal/pedidos/${ctx.ped1}/remito-pdf`, { token: admin, raw: true });
  if (r.status !== 200 || !r.tipo.includes("pdf") || r.largo < 1000) throw new Error(JSON.stringify(r));
});

await paso("reparto: asignar camión, ubicación, ordenar, despachar y entregar (envases)", async () => {
  esperar(await llamar("POST", "/internal/reparto/asignar-camion", { token: admin, body: { pedido_ids: [ctx.ped1, ctx.ped2], camion_asignado: "Camión 1" } }), [200]);
  esperar(await llamar("PUT", "/internal/reparto/base", { token: admin, body: { lat: -31.73, lng: -60.52 } }), [200]);
  esperar(await llamar("PUT", `/internal/clientes/${ctx["La Esquina"]}/ubicacion`, { token: rep, body: { lat: -31.74, lng: -60.53 } }), [200]);
  esperar(await llamar("PUT", `/internal/clientes/${ctx["El Sol"]}/ubicacion`, { token: rep, body: { lat: -31.731, lng: -60.521 } }), [200]);
  const o = esperar(await llamar("POST", "/internal/reparto/ordenar", { token: rep, body: { pedido_ids: [ctx.ped1, ctx.ped2] } }), [200]);
  if (o.orden[0] !== ctx.ped2) throw new Error(`orden ${o.orden}`);
  const hr = esperar(await llamar("GET", "/internal/reparto/hoja-ruta", { token: rep }), [200]);
  if (!hr[0]?.mapa) throw new Error("sin mapa");
  for (const id of [ctx.ped1, ctx.ped2]) esperar(await llamar("PATCH", `/internal/pedidos/${id}/estado`, { token: admin, body: { estado: "DESPACHADO" } }), [200]);
  for (const id of [ctx.ped1, ctx.ped2]) esperar(await llamar("PATCH", `/internal/pedidos/${id}/estado`, { token: rep, body: { estado: "ENTREGADO" } }), [200]);
  const s = esperar(await llamar("GET", "/internal/deposito/envases/saldos", { token: rep }), [200]);
  if (s[0]?.envases[0]?.saldo !== 3) throw new Error(`saldos ${JSON.stringify(s)}`);
  esperar(await llamar("POST", "/internal/deposito/envases/movimientos", { token: rep, body: { cliente_comercio_id: ctx["La Esquina"], envase_id: ctx.envase, tipo: "DEVOLUCION", cantidad: 2 } }), [200]);
  return `orden ${o.orden.join(",")}, ${o.km_aprox} km`;
});

await paso("cobranza con dos cheques y recibo PDF", async () => {
  const r = esperar(
    await llamar("POST", "/internal/cuentas-corrientes/cobranzas", {
      token: admin,
      body: { cliente_comercio_id: ctx["La Esquina"], metodo_pago: "CHEQUE", monto: 50000, cheques: [{ banco: "Banco Nación", numero: "111", fecha_pago: hoy, monto: 30000 }, { banco: "Galicia", numero: "222", fecha_pago: enDias(20), monto: 20000, es_echeq: true }] },
    }),
    [201],
  );
  const pdf = await llamar("GET", `/internal/cuentas-corrientes/recibos/${r.recibo_id}/pdf`, { token: admin, raw: true });
  if (pdf.status !== 200 || pdf.largo < 1000) throw new Error("recibo");
  const ch = esperar(await llamar("GET", "/internal/cheques?estado=EN_CARTERA", { token: admin }), [200]);
  ctx.cheques = ch.map((c) => c.id);
  const dep = await llamar("POST", "/internal/cheques/depositar", { token: admin, body: { ids: ctx.cheques } });
  esperar(dep, [400]); // el diferido no se puede depositar
  esperar(await llamar("POST", "/internal/cheques/depositar", { token: admin, body: { ids: [ch.find((c) => c.numero === "111").id] } }), [200]);
  const res = esperar(await llamar("GET", "/internal/cheques/resumen", { token: admin }), [200]);
  return `en cartera ${res.en_cartera.total}, depositados ${res.depositados.total}`;
});

await paso("conciliación bancaria (extracto CSV)", async () => {
  const csv = `Banco\nFecha;Concepto;Débito;Crédito\n${hoy.split("-").reverse().join("/")};TRANSF CUIT 30-71422980-1 EL SOL;;5.000,00\n${hoy.split("-").reverse().join("/")};COMISION;150,00;\n`;
  const fd = new FormData();
  fd.append("file", new Blob([csv], { type: "text/csv" }), "extracto.csv");
  const imp = esperar(await llamar("POST", "/internal/conciliacion/extracto", { token: admin, form: fd }), [200]);
  if (imp.nuevas !== 1) throw new Error(JSON.stringify(imp));
  const pend = esperar(await llamar("GET", "/internal/conciliacion/pendientes", { token: admin }), [200]);
  const s = pend[0].sugeridos[0];
  if (s?.cliente_comercio_id !== ctx["El Sol"]) throw new Error(`sugerencia ${JSON.stringify(pend[0])}`);
  esperar(await llamar("POST", `/internal/conciliacion/${pend[0].id}/cobrar`, { token: admin, body: { cliente_comercio_id: s.cliente_comercio_id } }), [200]);
  const fd2 = new FormData();
  fd2.append("file", new Blob([csv], { type: "text/csv" }), "extracto.csv");
  const otra = esperar(await llamar("POST", "/internal/conciliacion/extracto", { token: admin, form: fd2 }), [200]);
  if (otra.nuevas !== 0) throw new Error("duplicó");
  return "sugerencia por CUIT y sin duplicar";
});

await paso("proveedor, compra recibida con vencimiento, aumento con deshacer", async () => {
  const pr = esperar(await llamar("POST", "/internal/proveedores", { token: admin, body: { razon_social: "Molinos SA", cuit: "30500005625" } }), [200, 201]);
  ctx.prov = pr.id;
  const c = esperar(
    await llamar("POST", "/internal/compras", {
      token: admin,
      body: { proveedor_id: pr.id, estado: "RECIBIDA", condicion: "CUENTA_CORRIENTE", actualizar_costos: false, items: [{ producto_id: ctx.A1, cantidad: 50, costo_unitario: 850, vencimiento: enDias(5) }] },
    }),
    [200, 201],
  );
  const v = esperar(await llamar("GET", "/internal/deposito/vencimientos?dias=30", { token: depo }), [200]);
  if (!v.lotes.some((l) => l.producto_id === ctx.A1)) throw new Error("sin lote");
  const prev2 = esperar(await llamar("POST", "/internal/precios/aumento", { token: admin, body: { alcance: "CATEGORIA", categoria_id: ctx.cat, porcentaje: 10, redondeo: 10 } }), [200]);
  const ap = esperar(await llamar("POST", "/internal/precios/aumento", { token: admin, body: { alcance: "CATEGORIA", categoria_id: ctx.cat, porcentaje: 10, redondeo: 10, confirmar: true } }), [200]);
  esperar(await llamar("POST", `/internal/precios/cambios/${ap.lote}/deshacer`, { token: admin }), [200]);
  const yerba = esperar(await llamar("GET", "/internal/productos?q=Yerba", { token: admin }), [200]);
  const y = (Array.isArray(yerba) ? yerba : yerba.items)[0];
  if (Number(y.precio_mayorista) !== 3000) throw new Error(`no deshizo ${y.precio_mayorista}`);
  return `compra ${c.numero}, ${prev2.cambios} precios previstos, deshecho`;
});

await paso("depósitos: sucursal, traspaso, pedido desde la sucursal", async () => {
  const d = esperar(await llamar("POST", "/internal/depositos", { token: admin, body: { nombre: "Sucursal Norte" } }), [201]);
  const lista = esperar(await llamar("GET", "/internal/depositos", { token: prev }), [200]);
  const principal = lista.find((x) => x.es_principal);
  esperar(await llamar("POST", "/internal/depositos/traspasos", { token: depo, body: { origen_id: principal.id, destino_id: d.id, items: [{ producto_id: ctx.A1, cantidad: 30 }] } }), [201]);
  const p = await llamar("POST", "/internal/pedidos", { token: prev, body: { cliente_comercio_id: ctx["El Sol"], lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", deposito_id: d.id, items: [{ producto_id: ctx.A1, cantidad: 31 }] } });
  esperar(p, [409]);
  const ok = esperar(await llamar("POST", "/internal/pedidos", { token: prev, body: { cliente_comercio_id: ctx["El Sol"], lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", deposito_id: d.id, items: [{ producto_id: ctx.A1, cantidad: 30 }] } }), [201]);
  ctx.ped3 = ok.pedidoId;
  const st = esperar(await llamar("GET", `/internal/depositos/stock?q=Arroz`, { token: depo }), [200]);
  const a = st.articulos[0];
  if ((a.por_deposito[d.id] || 0) !== 0) throw new Error(JSON.stringify(a));
  esperar(await llamar("PATCH", `/internal/pedidos/${ctx.ped3}/estado`, { token: admin, body: { estado: "CANCELADO" } }), [200]);
  const st2 = esperar(await llamar("GET", `/internal/depositos/stock?q=Arroz`, { token: depo }), [200]);
  if (st2.articulos[0].por_deposito[d.id] !== 30) throw new Error("no volvió a la sucursal");
  const prods = esperar(await llamar("GET", `/internal/productos?solo_con_stock=true&deposito_id=${d.id}`, { token: prev }), [200]);
  return `stock en sucursal visto por preventa: ${(Array.isArray(prods) ? prods : prods.items).map((x) => `${x.sku}=${x.stock_actual}`).join(" ")}`;
});

await paso("bajas, conteo y vencimientos", async () => {
  esperar(await llamar("POST", "/internal/deposito/ajustes", { token: depo, body: { producto_id: ctx.Y1, cantidad: -2, motivo: "ROTO" } }), [200]);
  const c = esperar(await llamar("GET", `/internal/deposito/conteo?categoria_id=${ctx.cat}`, { token: depo }), [200]);
  const y = c.find((x) => x.id === ctx.Y1);
  const r = esperar(await llamar("POST", "/internal/deposito/conteo", { token: depo, body: { items: [{ producto_id: ctx.Y1, contado: y.stock_actual - 1 }] } }), [200]);
  const aj = esperar(await llamar("GET", "/internal/deposito/ajustes", { token: depo }), [200]);
  return `${r.ajustados} ajustado, pérdidas del mes ${aj.perdidas}`;
});

await paso("caja: abrir, gasto en efectivo, cerrar con arqueo", async () => {
  esperar(await llamar("POST", "/internal/caja/abrir", { token: admin, body: { saldo_inicial: 10000 } }), [201]);
  esperar(await llamar("POST", "/internal/gastos", { token: admin, body: { fecha: hoy, categoria: "Combustible", monto: 3000, medio_pago: "EFECTIVO" } }), [201]);
  esperar(await llamar("POST", "/internal/caja/movimientos", { token: admin, body: { tipo: "APORTE", monto: 500 } }), [201]);
  const c = esperar(await llamar("GET", "/internal/caja", { token: admin }), [200]);
  if (c.abierta.esperado !== 7500) throw new Error(`esperado ${c.abierta.esperado}`);
  const cierre = esperar(await llamar("POST", "/internal/caja/cerrar", { token: admin, body: { contado: 7400 } }), [200]);
  return `diferencia ${cierre.diferencia}`;
});

await paso("rentabilidad y comisiones", async () => {
  const r = esperar(await llamar("GET", "/internal/rentabilidad", { token: admin }), [200]);
  const c = esperar(await llamar("GET", "/internal/comisiones", { token: admin }), [200]);
  const lucia = c.vendedores.find((v) => v.usuario_id === ctx.lucia);
  const mi = esperar(await llamar("GET", "/internal/comisiones/mi-mes", { token: prev }), [200]);
  const l = esperar(await llamar("POST", "/internal/comisiones/liquidar", { token: admin, body: { usuario_id: ctx.lucia, desde: `${hoy.slice(0, 7)}-01`, hasta: hoy } }), [201]);
  esperar(await llamar("POST", "/internal/comisiones/liquidar", { token: admin, body: { usuario_id: ctx.lucia, desde: `${hoy.slice(0, 7)}-01`, hasta: hoy } }), [409]);
  return `ventas ${r.ventas}, margen ${r.margen_bruto}, resultado ${r.resultado}; comisión Lucía ${lucia.comision} (ella ve ${mi.comision}), liquidada ${l.comision}`;
});

await paso("facturación: configuración y vista previa (sin llamar a ARCA)", async () => {
  esperar(
    await llamar("PUT", "/internal/facturacion/config", {
      token: admin,
      body: { cuit: "30714567892", razon_social: "Prueba SRL", domicilio_fiscal: "Calle 1", condicion_iva: "RESPONSABLE_INSCRIPTO", inicio_actividades: "2015-01-01", punto_venta: 3, delegacion_confirmada: true },
    }),
    [200],
  );
  const v = esperar(await llamar("GET", `/internal/facturacion/pedidos/${ctx.ped1}/vista-previa`, { token: admin }), [200]);
  return `${v.tipo.nombre} ${v.tipo.letra}, neto ${v.neto}, IVA ${v.iva}, total ${v.total}`;
});

await paso("tablero, inteligencia, cuentas, comanda", async () => {
  esperar(await llamar("GET", "/internal/dashboard/resumen", { token: admin }), [200]);
  esperar(await llamar("GET", "/internal/inteligencia/alertas", { token: admin }), [200]);
  esperar(await llamar("GET", "/internal/cuentas-corrientes/resumen", { token: admin }), [200]);
  esperar(await llamar("GET", "/internal/pedidos/hoja-carga?deposito=principal", { token: depo }), [200]);
  const e = await llamar("GET", `/internal/cuentas-corrientes/${ctx["La Esquina"]}/estado-pdf`, { token: admin, raw: true });
  if (e.status !== 200) throw new Error("estado de cuenta PDF");
});

await paso("portal público y bot", async () => {
  const cat = esperar(await llamar("GET", "/public/t/prueba/catalogo"), [200]);
  if (!cat.productos.length || cat.promociones.length !== 1) throw new Error("catálogo/promos");
  const r = await fetch(`${B}/bot/1/productos?telefono=1123456789`, { headers: { Authorization: `Bearer ${process.env.BOT_API_KEY}` } });
  const j = await r.json();
  if (r.status !== 200) throw new Error(`bot ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  const y = j.data.productos.find((p) => p.sku === "Y1");
  return `bot ve promo: ${y?.promo}`;
});

await paso("seguridad: otro rol / otra distribuidora", async () => {
  esperar(await llamar("GET", "/internal/caja", { token: prev }), [403]);
  esperar(await llamar("GET", "/internal/rentabilidad", { token: depo }), [403]);
  esperar(await llamar("GET", "/internal/cheques", { token: rep }), [403]);
});

console.log(resultados.join("\n"));
console.log(`\n${resultados.length - fallas}/${resultados.length} pasos bien`);
process.exit(fallas ? 1 : 0);
