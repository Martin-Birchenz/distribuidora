const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const { existenTablas, existeColumna } = require("../utils/esquema");
const { digitoVerificador } = require("../utils/barras");
const CATALOGO = require("../demo/catalogo.json");

/**
 * Datos de demostración (migración 023): llena una distribuidora vacía con unos 45 días de
 * actividad inventada (artículos con fotos, comercios, proveedores, compras, pedidos,
 * cobranzas, cheques, gastos, presupuestos…) usando las mismas reglas del sistema, y
 * después corre las fechas hacia atrás. Solo SuperAdmin. Se puede borrar después.
 */

const DIAS = 45;
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const red10 = (n) => Math.round(n / 10) * 10;

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

// Azar con semilla: la demo sale parecida cada vez
function azar(semilla) {
  let s = semilla >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.entre = (a, b) => a + Math.floor(f() * (b - a + 1));
  f.uno = (lista) => lista[Math.floor(f() * lista.length)];
  f.varios = (lista, n) => {
    const copia = [...lista];
    const out = [];
    while (out.length < n && copia.length) out.push(copia.splice(Math.floor(f() * copia.length), 1)[0]);
    return out;
  };
  return f;
}

const COMERCIOS = [
  ["Almacén Los Tilos", "Centro", "Av. Colón 1250", 2500000, "MAYORISTA"],
  ["Despensa Doña Marta", "Centro", "Bv. San Juan 845", 1500000, "MAYORISTA"],
  ["Autoservicio El Progreso", "Alta Córdoba", "Jerónimo Luis de Cabrera 512", 4000000, "ESPECIAL"],
  ["Kiosco La Esquina", "Nueva Córdoba", "Obispo Trejo 960", 800000, "MINORISTA"],
  ["Minimercado San Cayetano", "General Paz", "25 de Mayo 1830", 3000000, "MAYORISTA"],
  ["Almacén Don Pepe", "Alberdi", "Santa Rosa 2140", 1200000, "MAYORISTA"],
  ["Supermercado Los Andes", "Cerro de las Rosas", "Av. Rafael Núñez 4410", 6000000, "ESPECIAL"],
  ["Despensa La Abuela", "Villa Cabrera", "Ricardo Rojas 7320", 1000000, "MAYORISTA"],
  ["Kiosco 24 hs El Faro", "Nueva Córdoba", "Bv. Illia 320", 600000, "MINORISTA"],
  ["Almacén Mi Barrio", "Barrio Jardín", "Av. Richieri 3150", 1800000, "MAYORISTA"],
  ["Autoservicio Don Bosco", "San Vicente", "San Jerónimo 2470", 2200000, "MAYORISTA"],
  ["Proveeduría Los Pinos", "Villa Allende", "Av. Goycoechea 680", 2800000, "ESPECIAL"],
  ["Despensa El Trébol", "Alta Córdoba", "Fragueiro 1980", 900000, "MAYORISTA"],
  ["Minimercado Lucía", "General Paz", "Av. Patria 640", 1600000, "MAYORISTA"],
  ["Almacén La Familia", "Alberdi", "Colombres 1520", 1100000, "MAYORISTA"],
  ["Autoservicio El Sol", "Barrio Jardín", "Av. Cruz Roja 410", 2400000, "MAYORISTA"],
  ["Despensa Rincón Criollo", "San Vicente", "Agustín Garzón 1670", 700000, "MAYORISTA"],
  ["Almacén Santa Rita", "Villa Cabrera", "Av. Rafael Núñez 3010", 1300000, "MAYORISTA"],
  ["Minimercado Don Julio", "Cerro de las Rosas", "Gauss 5680", 2000000, "MAYORISTA"],
  ["Kiosco El Estudiante", "Nueva Córdoba", "Independencia 1170", 500000, "MINORISTA"],
  ["Despensa Las Heras", "Centro", "Av. Olmos 510", 900000, "MAYORISTA"],
  ["Almacén El Puente", "General Paz", "Juan B. Justo 2210", 1400000, "MAYORISTA"],
  ["Autoservicio Nuevo Día", "Alta Córdoba", "Rodríguez Peña 2830", 2600000, "MAYORISTA"],
  ["Despensa Pequeña Ana", "Villa Allende", "Río de Janeiro 1240", 350000, "MAYORISTA"],
];
// Centro aproximado de cada zona (Córdoba capital)
const ZONAS = {
  Centro: [-31.4167, -64.1833],
  "Nueva Córdoba": [-31.4245, -64.1868],
  "Alta Córdoba": [-31.3955, -64.1835],
  "General Paz": [-31.4122, -64.1608],
  Alberdi: [-31.4087, -64.2075],
  "Cerro de las Rosas": [-31.3683, -64.2271],
  "Villa Cabrera": [-31.3804, -64.2012],
  "Barrio Jardín": [-31.4428, -64.1752],
  "San Vicente": [-31.4237, -64.1477],
  "Villa Allende": [-31.2945, -64.2953],
};
const PROVEEDORES = [
  ["Yerbatera Sierra Alta SA", "Sierra Alta", ["Sierra Alta", "Don Anselmo", "Ingenio Norte", "Campo Dorado", "Huerta Fresca", "Salinas Grandes"], "1,4", 30],
  ["Molinos del Sur SA", "Molinos del Sur", ["Molino del Sur", "La Nonna Rosa"], "2", 30],
  ["Distribuidora Andina de Bebidas SRL", "Andina Bebidas", ["Burbuja", "Manantial Serrano", "Frutal", "Cumbre", "Viejo Lagar"], "1,3,5", 15],
  ["Lácteos Valle Verde SA", "Valle Verde", ["Valle Verde"], "2,5", 15],
  ["Golosinas y Galletitas Dulzura SA", "Dulzura", ["Dulzura", "Crocante", "Crunch"], "3", 30],
  ["Química Brillo SRL", "Química Brillo", ["Brillo", "Espuma Blanca", "Nube", "Natura Sol", "Sonrisa"], "4", 30],
  ["Importadora del Plata SA", "Del Plata Import", ["Highland Crest", "Olivar del Mar", "Tostadero Andino"], "", 15],
];
const EQUIPO = [
  ["Lucas Ferreyra", "PREVENTISTA"],
  ["Valentina Ríos", "PREVENTISTA"],
  ["Martín Aguirre", "REPARTIDOR"],
];
const COTIZACIONES = [
  [-44, 1520],
  [-24, 1580],
  [-3, 1645],
];

class DemoService {
  habilitada() {
    return existenTablas(["demo_cargas"]);
  }

  async _exigir() {
    if (!(await this.habilitada())) throw error(503, "Para cargar la demo hay que aplicar la migración 023", { codigo: "FALTA_MIGRACION" });
  }

  async estado(distribuidoraId) {
    if (!(await this.habilitada())) return { estado: null };
    const [[d]] = await pool.query(`SELECT estado, detalle, created_at, terminado_at FROM demo_cargas WHERE distribuidora_id = ?`, [distribuidoraId]);
    return d || { estado: null };
  }

  async estados() {
    if (!(await this.habilitada())) return {};
    const [rows] = await pool.query(`SELECT distribuidora_id, estado, detalle FROM demo_cargas`);
    return Object.fromEntries(rows.map((r) => [r.distribuidora_id, { estado: r.estado, detalle: r.detalle }]));
  }

  /** Arranca la carga en segundo plano (tarda unos minutos); el avance se ve con estado(). */
  async iniciar(distribuidoraId, userId, baseImagenes) {
    await this._exigir();
    const [[dist]] = await pool.query(`SELECT id, nombre_fantasia FROM distribuidoras WHERE id = ? AND deleted_at IS NULL`, [distribuidoraId]);
    if (!dist) throw error(404, "Distribuidora no encontrada");
    const [[uso]] = await pool.query(
      `SELECT (SELECT COUNT(*) FROM productos WHERE distribuidora_id = ?) AS productos,
              (SELECT COUNT(*) FROM pedidos WHERE distribuidora_id = ?) AS pedidos,
              (SELECT COUNT(*) FROM clientes_comercios WHERE distribuidora_id = ?) AS comercios`,
      [distribuidoraId, distribuidoraId, distribuidoraId],
    );
    if (Number(uso.productos) || Number(uso.pedidos) || Number(uso.comercios)) {
      throw error(409, `${dist.nombre_fantasia} ya tiene datos cargados: la demo solo se carga en una distribuidora vacía.`);
    }
    // Una sola carga a la vez: si ya hay una marca, se rechaza (después de un error, primero se borra)
    try {
      await pool.query(`INSERT INTO demo_cargas (distribuidora_id, estado, detalle) VALUES (?, 'CARGANDO', 'Empezando…')`, [distribuidoraId]);
    } catch (e) {
      if (e.code !== "ER_DUP_ENTRY") throw e;
      throw error(409, "La demo ya se cargó (o se está cargando) en esta distribuidora. Para volver a cargarla, primero borrala.");
    }
    setImmediate(() => {
      this.generar(distribuidoraId, userId, baseImagenes)
        .then(() => pool.query(`UPDATE demo_cargas SET estado = 'LISTA', detalle = 'Lista', terminado_at = NOW() WHERE distribuidora_id = ?`, [distribuidoraId]))
        .catch((e) => {
          console.error("[demo]", e);
          return pool.query(`UPDATE demo_cargas SET estado = 'ERROR', detalle = ?, terminado_at = NOW() WHERE distribuidora_id = ?`, [
            `No se pudo terminar: ${e.message}`.slice(0, 255),
            distribuidoraId,
          ]);
        });
    });
    return { iniciada: true, distribuidora: dist.nombre_fantasia };
  }

  async _avance(d, texto) {
    await pool.query(`UPDATE demo_cargas SET detalle = ? WHERE distribuidora_id = ?`, [texto.slice(0, 255), d]);
  }

  /** La carga en sí. Se puede llamar directo (pruebas). */
  async generar(d, superUserId, baseImagenes = "") {
    const rnd = azar(20261218 + d);
    const svc = {
      catalogo: require("./catalogo.service"),
      clientes: require("./cliente.service"),
      pedidos: require("./pedido.service"),
      cuentas: require("./cuentaCorriente.service"),
      compras: require("./compras.service"),
      proveedores: require("./proveedores.service"),
      promos: require("./promociones.service"),
      cheques: require("./cheques.service"),
      finanzas: require("./finanzas.service"),
      fijos: require("./gastosFijos.service"),
      presupuestos: require("./presupuestos.service"),
      comisiones: require("./comisiones.service"),
      deposito: require("./deposito.service"),
      reparto: require("./reparto.service"),
      dolar: require("./dolar.service"),
    };
    const { createProductoSchema } = require("../schemas/catalogo.schema");
    const { createClienteSchema } = require("../schemas/cliente.schema");
    const tiene = async (...t) => existenTablas(t);

    // ── Reloj: cada operación se hace "ahora" y después se le pone la fecha simulada ──
    const ahora = new Date();
    const hoyAR = new Date(ahora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const fechaDia = (n) => {
      const x = new Date(`${hoyAR}T12:00:00Z`);
      x.setUTCDate(x.getUTCDate() + n);
      return x.toISOString().slice(0, 10);
    };
    // Momento (UTC) del día n a la hora local h:m; el de hoy nunca pasa de ahora
    const momento = (n, h, m = 0) => {
      const t = new Date(`${fechaDia(n)}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`);
      return n === 0 && t > ahora ? new Date(ahora.getTime() - rnd.entre(1, 40) * 60000) : t;
    };
    const TABLAS = [
      "pedidos",
      "cuenta_corriente_movimientos",
      "stock_movimientos",
      "compras",
      "proveedor_movimientos",
      "cheques",
      "gastos",
      "lotes",
      "stock_ajustes",
      "gasto_fijo_pagos",
      "presupuestos",
      "cotizaciones_dolar",
      "envase_movimientos",
    ];
    const presentes = [];
    for (const t of TABLAS) if (await tiene(t)) presentes.push(t);
    const marca = async () => {
      const m = {};
      for (const t of presentes) {
        const [[x]] = await pool.query(`SELECT COALESCE(MAX(id), 0) AS id FROM ${t} WHERE distribuidora_id = ?`, [d]);
        m[t] = Number(x.id);
      }
      return m;
    };
    const fechar = async (desde, cuando) => {
      for (const t of presentes) {
        await pool.query(`UPDATE ${t} SET created_at = ? WHERE distribuidora_id = ? AND id > ?`, [cuando, d, desde[t]]);
      }
      if (presentes.includes("pedidos")) await pool.query(`UPDATE pedidos SET updated_at = ? WHERE distribuidora_id = ? AND id > ?`, [cuando, d, desde.pedidos]);
      return marca();
    };
    let reloj = await marca();
    const enFecha = async (cuando, fn) => {
      const r = await fn();
      reloj = await fechar(reloj, cuando);
      return r;
    };

    // ── Marca y equipo ──
    await this._avance(d, "Marca, equipo y catálogo…");
    const base = String(baseImagenes || "").replace(/\/+$/, "");
    const img = (archivo) => (base ? `${base}/demo/${archivo}` : null);
    await pool.query(
      `INSERT INTO distribuidora_settings (distribuidora_id, logo_url, banner_url, min_order_web) VALUES (?, ?, ?, 50000)
       ON DUPLICATE KEY UPDATE logo_url = COALESCE(logo_url, VALUES(logo_url)), banner_url = COALESCE(banner_url, VALUES(banner_url))`,
      [d, img("logo.png"), img("banner.png")],
    );
    const equipo = {};
    for (const [nombre, rol] of EQUIPO) {
      // Usuarios de muestra desactivados: no pueden entrar ni ocupan lugar del plan
      const email = `demo-${d}-${nombre.split(" ")[0].toLowerCase()}@gestormayorista.invalid`;
      const hash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10);
      const [u] = await pool.query(`INSERT INTO users (distribuidora_id, full_name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 0)`, [
        d,
        `${nombre} (demo)`,
        email,
        hash,
        rol,
      ]);
      equipo[nombre] = u.insertId;
    }
    const preventistas = [equipo["Lucas Ferreyra"], equipo["Valentina Ríos"]];

    // ── Catálogo ──
    const categorias = {};
    for (const [i, nombre] of CATALOGO.categorias.entries()) {
      const c = await svc.catalogo.crearCategoria(d, { nombre, orden: i + 1 });
      categorias[nombre] = c.id || c.insertId;
    }
    const conBarras = await existeColumna("productos", "codigo_barras");
    const cotizacionHoy = COTIZACIONES[COTIZACIONES.length - 1][1];
    const productos = [];
    for (const [i, p] of CATALOGO.productos.entries()) {
      const [sku, nombre, marcaP, cat, unidad, costoBase, mayBase, , , , stockMin, destacado] = p;
      const usd = CATALOGO.usd[sku] || null;
      const costo = usd ? r2(usd * COTIZACIONES[0][1]) : costoBase;
      const may = usd ? red10(costo * 1.42) : mayBase;
      const ean = `779${String(9100000 + d * 100 + i).padStart(9, "0")}`.slice(0, 12);
      const data = createProductoSchema.parse({
        sku,
        nombre,
        marca: marcaP,
        categoria_id: categorias[cat],
        unidad_venta: unidad,
        image_url: img(`productos/${sku.toLowerCase()}.png`) || "",
        costo_reposicion: costo,
        precio_mayorista: may,
        precio_minorista: red10(may * 1.22),
        precio_especial: red10(may * 0.95),
        stock_actual: 0,
        stock_minimo: Math.max(5, Math.round(stockMin / 6)),
        visible_en_web: Boolean(destacado) || rnd() < 0.6,
        ...(conBarras ? { codigo_barras: `${ean}${digitoVerificador(ean)}` } : {}),
      });
      const creado = await svc.catalogo.crearProducto(d, data);
      productos.push({ id: creado.id, sku, nombre, marca: marcaP, cat, usd, objetivo: stockMin, costo, may });
    }
    const porSku = Object.fromEntries(productos.map((p) => [p.sku, p]));

    // ── Dólar (los importados se costean en dólares) ──
    const conDolar = (await tiene("cotizaciones_dolar")) && (await existeColumna("productos", "costo_usd"));
    if (conDolar) {
      await enFecha(momento(COTIZACIONES[0][0], 10), () =>
        pool.query(`INSERT INTO cotizaciones_dolar (distribuidora_id, valor, usuario_id) VALUES (?, ?, NULL)`, [d, COTIZACIONES[0][1]]),
      );
      for (const p of productos.filter((x) => x.usd)) await pool.query(`UPDATE productos SET costo_usd = ? WHERE id = ?`, [p.usd, p.id]);
    }

    // ── Proveedores ──
    await this._avance(d, "Proveedores y comercios…");
    const proveedores = [];
    if (await tiene("proveedores", "compras")) {
      for (const [razon, fantasia, marcas, dias, plazo] of PROVEEDORES) {
        const pr = await svc.proveedores.crear(d, superUserId, {
          razon_social: razon,
          nombre_fantasia: fantasia,
          plazo_pago_dias: plazo,
          demora_entrega_dias: rnd.entre(2, 6),
          contacto: rnd.uno(["Carlos", "Sofía", "Hernán", "Paula", "Diego", "Mariela"]) + " (ventas)",
          ...(dias && (await existeColumna("proveedores", "dias_visita")) ? { dias_visita: dias } : {}),
        });
        proveedores.push({ id: pr.id, marcas, plazo, productos: productos.filter((p) => marcas.includes(p.marca)) });
      }
    }

    // ── Comercios ──
    const comercios = [];
    const conUbicacion = await existeColumna("clientes_comercios", "lat");
    for (const [i, [nombre, zona, direccion, tope, lista]] of COMERCIOS.entries()) {
      const datos = createClienteSchema.parse({
        nombre_fantasia: nombre,
        razon_social: rnd() < 0.5 ? `${nombre.split(" ").slice(-2).join(" ")} SRL` : null,
        direccion: `${direccion}, Córdoba`,
        zona_reparto: zona,
        lista_precio_default: lista,
        credit_limit: i === COMERCIOS.length - 1 ? 350000 : tope * 2,
        web_access_enabled: i < 2,
        ...(i < 2 ? { web_pin: "1234" } : {}),
      });
      const c = await svc.clientes.crearComercio(d, superUserId, datos);
      const id = c.id || c.insertId;
      if (conUbicacion) {
        const [lat, lng] = ZONAS[zona];
        await pool.query(`UPDATE clientes_comercios SET lat = ?, lng = ? WHERE id = ?`, [lat + (rnd() - 0.5) * 0.014, lng + (rnd() - 0.5) * 0.014, id]);
      }
      comercios.push({ id, nombre, zona, tope, peso: lista === "ESPECIAL" ? 3 : lista === "MINORISTA" ? 1 : 2 });
    }
    if (await existeColumna("clientes_comercios", "bonificacion_pct")) {
      for (const c of comercios.slice(2, 4)) await pool.query(`UPDATE clientes_comercios SET bonificacion_pct = ? WHERE id = ?`, [rnd.uno([3, 5]), c.id]);
    }
    if (await tiene("reparto_base")) await svc.reparto.guardarBase(d, { lat: -31.4302, lng: -64.2111 }).catch(() => {});

    // ── Promos, comisiones, envases, gastos fijos ──
    if (await tiene("promociones")) {
      for (const body of [
        { nombre: "Yerba: 10% desde 10 bultos", tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: porSku["YER-1K"].id, porcentaje: 10, cantidad_minima: 10 },
        { nombre: "Gaseosa cola: lleva 6, paga 5", tipo: "LLEVA_PAGA", alcance: "PRODUCTO", producto_id: porSku["COL-225"].id, lleva: 6, paga: 5 },
        { nombre: "Limpieza: 5% desde 5 bultos", tipo: "DESCUENTO", alcance: "CATEGORIA", categoria_id: categorias.Limpieza, porcentaje: 5, cantidad_minima: 5 },
      ]) {
        await svc.promos.crear(d, superUserId, body).catch((e) => console.error("[demo] promo", e.message));
      }
    }
    if (await tiene("comision_config")) {
      for (const id of preventistas) await svc.comisiones.configurar(d, id, { base: "VENTA", porcentaje: 3 }).catch(() => {});
    }
    let envaseId = null;
    if (await tiene("envases", "producto_envases", "envase_movimientos")) {
      const e = await svc.deposito.guardarEnvase(d, null, { nombre: "Cajón cerveza 1 L", valor: 9500 }).catch(() => null);
      envaseId = e?.id || null;
      if (envaseId) await svc.deposito.vincular(d, envaseId, { producto_id: porSku["CER-1L"].id, cantidad: 1 }).catch(() => {});
    }

    // ── Compra inicial de mercadería ──
    await this._avance(d, "Compras a proveedores…");
    const stock = new Map(productos.map((p) => [p.id, 0]));
    const comprar = async (prov, n, inicial, cuando = null) => {
      const items = prov.productos
        .filter((p) => inicial || stock.get(p.id) < p.objetivo * 0.6)
        .map((p) => {
          const cantidad = Math.max(6, Math.round(p.objetivo * (inicial ? 1.4 : 1.1) - stock.get(p.id)));
          const vence = ["Lácteos", "Galletitas y snacks", "Kiosco"].includes(p.cat) ? fechaDia(n + rnd.entre(45, 120)) : null;
          return { producto_id: p.id, cantidad, costo_unitario: p.usd ? r2(p.usd * this._cot(n)) : p.costo, ...(vence ? { vencimiento: vence } : {}) };
        });
      if (!items.length) return;
      await enFecha(cuando || momento(n, rnd.entre(8, 10), rnd.entre(0, 59)), () =>
        svc.compras.crear(d, superUserId, {
          proveedor_id: prov.id,
          estado: "RECIBIDA",
          condicion: "CUENTA_CORRIENTE",
          tipo_comprobante: "FACTURA_A",
          numero_comprobante: `0003-${String(rnd.entre(10000, 99999)).padStart(8, "0")}`,
          fecha: fechaDia(n),
          actualizar_costos: false,
          iva: 0,
          items,
        }),
      );
      for (const it of items) stock.set(it.producto_id, stock.get(it.producto_id) + it.cantidad);
    };
    if (proveedores.length) {
      for (const prov of proveedores) await comprar(prov, -DIAS - 1, true);
    } else {
      for (const p of productos) {
        await svc.catalogo.ajustarStock(d, p.id, Math.round(p.objetivo * 1.6));
        stock.set(p.id, Math.round(p.objetivo * 1.6));
      }
    }
    // Un lote que vence pronto, para que se vea el aviso
    if (await tiene("lotes")) {
      await enFecha(momento(-20, 9), () =>
        pool.query(`INSERT INTO lotes (distribuidora_id, producto_id, codigo, vencimiento, cantidad, origen) VALUES (?, ?, 'L2611', ?, 12, 'MANUAL')`, [
          d,
          porSku["DDL-400"].id,
          fechaDia(12),
        ]).catch(() => {}),
      );
    }

    // ── Gastos fijos ──
    if (await tiene("gastos_fijos", "gasto_fijo_pagos")) {
      const fijos = [
        ["Alquiler del depósito", "Alquiler", 1350000, 1, 10],
        ["Luz del depósito", "Servicios (luz, agua, internet)", 285000, 2, 18],
        ["Internet y telefonía", "Servicios (luz, agua, internet)", 48000, 1, 20],
        ["Estudio contable", "Otros", 210000, 1, 5],
        ["Seguro de los camiones", "Seguros", 238000, 1, 22],
        ["Ingresos Brutos (anticipo)", "Impuestos y tasas", 390000, 1, 15],
      ];
      for (const [nombre, categoria, monto, frec, dia] of fijos) {
        // Primer vencimiento hace ~2 meses: se pagan los vencidos y queda el próximo
        let venc = new Date(`${fechaDia(-DIAS - 20).slice(0, 8)}${String(dia).padStart(2, "0")}T12:00:00Z`).toISOString().slice(0, 10);
        const f = await svc.fijos.crear(d, { nombre, categoria, monto, frecuencia_meses: frec, proximo_vencimiento: venc, medio_pago: "TRANSFERENCIA", aviso_dias: 5 });
        let guarda = 0;
        while (venc < fechaDia(nombre.startsWith("Estudio") ? 3 : -1) && guarda++ < 6) {
          const pagoDia = Math.max(-DIAS, Math.round((new Date(`${venc}T12:00:00Z`) - new Date(`${hoyAR}T12:00:00Z`)) / 86400000) - rnd.entre(0, 2));
          const r = await enFecha(momento(pagoDia, 11), () =>
            svc.fijos.pagar(d, superUserId, f.id, { monto: r2(monto * (1 + (rnd() - 0.5) * 0.06)), fecha: fechaDia(pagoDia) }),
          );
          venc = r.siguiente;
        }
      }
    }

    // Reloj del día: cada operación va unos minutos después de la anterior (así los saldos
    // de las cuentas quedan en el mismo orden en que se calcularon)
    let horaDia = null;
    const proxima = (n, hInicio = 8) => {
      if (!horaDia || horaDia.n !== n) horaDia = { n, t: momento(n, hInicio, 0).getTime() };
      horaDia.t += rnd.entre(3, 14) * 60000;
      let t = new Date(horaDia.t);
      if (n === 0 && t > ahora) {
        horaDia.t = Math.min(horaDia.t, ahora.getTime() - 60000);
        t = new Date(horaDia.t);
      }
      return t;
    };

    // ── 45 días de trabajo ──
    const conCaja = await tiene("caja_sesiones", "caja_movimientos");
    const cheques = [];
    const elegirComercio = () => {
      const pesos = comercios.slice(0, -1).flatMap((c) => Array(c.peso).fill(c));
      return rnd.uno(pesos);
    };
    const hoyPedidos = [];
    let aEntregar = [];
    for (let n = -DIAS; n <= 0; n++) {
      const fecha = new Date(`${fechaDia(n)}T12:00:00Z`);
      const diaSemana = fecha.getUTCDay();
      if (diaSemana === 0) continue;
      if (n % 5 === 0) await this._avance(d, `Pedidos y cobranzas: día ${DIAS + n + 1} de ${DIAS + 1}…`);

      // A primera hora se entregan los pedidos del día anterior
      const quedan = [];
      for (const e of aEntregar) {
        if (n === 0 && rnd() < 0.5) {
          quedan.push(e);
          continue;
        }
        await enFecha(proxima(n), () => svc.pedidos.cambiarEstadoPedido(d, superUserId, "SUPERADMIN", e.id, "ENTREGADO"));
        if (envaseId && e.cerveza && rnd() < 0.5) {
          await enFecha(proxima(n), () =>
            svc.deposito.movimiento(d, superUserId, { cliente_comercio_id: e.comercio, envase_id: envaseId, tipo: "DEVOLUCION", cantidad: rnd.entre(1, 3) }, {}).catch(() => {}),
          );
        }
      }
      aEntregar = [];

      // Reposición: cada proveedor pasa su día; si falta mercadería, se le compra
      for (const [i, prov] of proveedores.entries()) {
        const dias = PROVEEDORES[i][3].split(",").filter(Boolean).map(Number);
        if ((dias.includes(diaSemana) || (dias.length === 0 && n % 14 === 0)) && n < 0) await comprar(prov, n, false, proxima(n));
      }

      // Pedidos del día
      const cuantos = n === 0 ? 7 : diaSemana === 6 ? rnd.entre(2, 3) : rnd.entre(4, 7);
      for (let k = 0; k < cuantos; k++) {
        const comercio = n === 0 && k === cuantos - 1 ? comercios[comercios.length - 1] : elegirComercio();
        const cuando = proxima(n);
        const disponibles = productos.filter((p) => stock.get(p.id) >= 3);
        if (disponibles.length < 3) break;
        const items = rnd.varios(disponibles, rnd.entre(2, 6)).map((p) => {
          let cant = rnd.entre(1, Math.min(6, Math.floor(stock.get(p.id) / 2)));
          if (p.sku === "YER-1K" && rnd() < 0.3) cant = Math.min(stock.get(p.id) - 1, 10);
          return { producto_id: p.id, cantidad: Math.max(1, cant) };
        });
        // El último de hoy: un pedido grande a un comercio con tope chico (queda para aprobar)
        if (n === 0 && k === cuantos - 1) items.forEach((it) => (it.cantidad = Math.min(stock.get(it.producto_id) - 1, it.cantidad + 4)));
        const r = rnd();
        const condicion = r < 0.7 ? "CUENTA_CORRIENTE" : r < 0.9 ? "CONTADO_ENTREGA" : "TRANSFERENCIA";
        const origen = rnd() < 0.12 ? "WEB_B2B" : rnd() < 0.08 ? "WHATSAPP_IA" : "CALLE_APP";
        const preventista = rnd.uno(preventistas);
        let pedido;
        try {
          pedido = await enFecha(cuando, () =>
            svc.pedidos.crearPedidoTransaccional({
              distribuidoraId: d,
              userId: origen === "CALLE_APP" ? preventista : null,
              payload: { cliente_comercio_id: comercio.id, lista_aplicada: "MAYORISTA", condicion_pago: condicion, origen, items },
              usarListaDelCliente: true,
            }),
          );
        } catch (e) {
          if (e.statusCode === 409 || e.statusCode === 400) continue;
          throw e;
        }
        for (const it of items) stock.set(it.producto_id, stock.get(it.producto_id) - it.cantidad);
        if (pedido.estado === "PENDIENTE_APROBACION") continue;
        const camion = rnd() < 0.55 ? "Camión 1 (Iveco)" : "Camión 2 (Mercedes)";
        await pool.query(`UPDATE pedidos SET camion_asignado = ? WHERE id = ?`, [camion, pedido.pedidoId]);
        if (n === 0) {
          hoyPedidos.push(pedido.pedidoId);
          continue;
        }
        if (rnd() < 0.03) {
          await enFecha(proxima(n), () => svc.pedidos.cambiarEstadoPedido(d, superUserId, "SUPERADMIN", pedido.pedidoId, "CANCELADO"));
          for (const it of items) stock.set(it.producto_id, stock.get(it.producto_id) + it.cantidad);
          continue;
        }
        aEntregar.push({ id: pedido.pedidoId, comercio: comercio.id, cerveza: items.some((it) => it.producto_id === porSku["CER-1L"].id) });
      }

      // Cobranzas: los comercios pagan lo que deben (parte o todo)
      if (n < 0) {
        const [deudores] = await pool.query(`SELECT id, current_balance FROM clientes_comercios WHERE distribuidora_id = ? AND current_balance > 20000`, [d]);
        for (const c of deudores) {
          if (rnd() > 0.42) continue;
          const debe = Number(c.current_balance);
          const monto = rnd() < 0.65 ? r2(debe) : Math.floor((debe * rnd.entre(40, 85)) / 100 / 1000) * 1000;
          if (monto <= 0) continue;
          const m = rnd();
          let metodo = m < 0.45 ? "EFECTIVO" : m < 0.8 ? "TRANSFERENCIA" : "CHEQUE";
          if (metodo === "CHEQUE" && !(await tiene("cheques"))) metodo = "TRANSFERENCIA";
          const payload = { cliente_comercio_id: c.id, metodo_pago: metodo, monto };
          if (metodo === "CHEQUE") {
            payload.cheques = [
              {
                banco: rnd.uno(["Banco de Córdoba", "Banco Nación", "Galicia", "Santander", "Macro", "BBVA"]),
                numero: String(rnd.entre(10000000, 99999999)),
                fecha_pago: fechaDia(n + rnd.entre(0, 35)),
                monto,
                es_echeq: rnd() < 0.4,
              },
            ];
          }
          await enFecha(proxima(n, 13), () => svc.cuentas.registrarCobranza(d, rnd.uno(preventistas), payload));
        }
        // Un cheque que ya va por los 27 días en cartera (para que se vea el aviso)
        if (n === -27 && (await tiene("cheques"))) {
          await enFecha(proxima(n), () =>
            svc.cuentas.registrarCobranza(d, preventistas[0], {
              cliente_comercio_id: comercios[4].id,
              metodo_pago: "CHEQUE",
              monto: 185000,
              cheques: [{ banco: "Banco de Córdoba", numero: "40718823", fecha_pago: fechaDia(-27), monto: 185000 }],
            }),
          );
          cheques.push("40718823");
        }
      }

      // Cheques: los que ya se pueden cobrar se depositan cada tanto
      if ((await tiene("cheques")) && n < -2 && diaSemana === 2) {
        const [aDepositar] = await pool.query(`SELECT id FROM cheques WHERE distribuidora_id = ? AND estado = 'EN_CARTERA' AND fecha_pago <= ? AND numero <> '40718823'`, [d, fechaDia(n)]);
        if (aDepositar.length) await enFecha(proxima(n), () => svc.cheques.depositar(d, superUserId, { ids: aDepositar.map((x) => x.id) }).catch(() => {}));
      }

      // Pagos a proveedores cada dos semanas
      if (proveedores.length && n < -3 && diaSemana === 5) {
        const [deudas] = await pool.query(`SELECT id, saldo FROM proveedores WHERE distribuidora_id = ? AND saldo > 0`, [d]);
        for (const p of deudas) {
          if (rnd() < 0.25) continue;
          const monto = Math.floor((Number(p.saldo) * rnd.entre(60, 100)) / 100 / 1000) * 1000;
          if (monto > 0) await enFecha(proxima(n, 15), () => svc.proveedores.registrarPago(d, superUserId, p.id, { monto, metodo_pago: "TRANSFERENCIA", referencia: "Transferencia" }));
        }
      }

      // Gastos variables
      if (await tiene("gastos")) {
        if (diaSemana % 2 === 1)
          await enFecha(proxima(n), () =>
            svc.finanzas.crearGasto(d, superUserId, {
              fecha: fechaDia(n),
              categoria: "Combustible",
              descripcion: rnd.uno(["Camión 1 (Iveco)", "Camión 2 (Mercedes)"]),
              monto: rnd.entre(55, 95) * 1000,
              medio_pago: "TARJETA",
            }),
          );
        if (fechaDia(n).endsWith("-01") || n === -DIAS)
          await enFecha(proxima(n), () =>
            svc.finanzas.crearGasto(d, superUserId, { fecha: fechaDia(n), categoria: "Sueldos y cargas", descripcion: "Sueldos del mes", monto: 4850000, medio_pago: "TRANSFERENCIA" }),
          );
        if (rnd() < 0.06)
          await enFecha(proxima(n), () =>
            svc.finanzas.crearGasto(d, superUserId, {
              fecha: fechaDia(n),
              categoria: "Mantenimiento de vehículos",
              descripcion: rnd.uno(["Cambio de aceite", "Cubiertas", "Service 40.000 km", "Frenos"]),
              monto: rnd.entre(90, 380) * 1000,
              medio_pago: "TRANSFERENCIA",
            }),
          );
      }

      // Cotización del dólar
      for (const [dia, valor] of COTIZACIONES.slice(1)) {
        if (conDolar && dia === n) {
          await enFecha(proxima(n), () => svc.dolar.actualizar(d, superUserId, { cotizacion: valor, mantener_margen: true, redondeo: 10, confirmar: true }));
        }
      }
    }

    // ── Hoy: reparto armado, caja abierta, cheque por vencer ──
    await this._avance(d, "Reparto de hoy, caja y presupuestos…");
    const paraDespachar = hoyPedidos.slice(0, 4);
    if (paraDespachar.length) {
      await pool.query(`UPDATE pedidos SET camion_asignado = 'Camión 1 (Iveco)' WHERE id IN (?)`, [paraDespachar]);
      await svc.reparto.ordenarParadas(d, { pedido_ids: paraDespachar }).catch(() => {});
      for (const id of paraDespachar) await enFecha(proxima(0), () => svc.pedidos.cambiarEstadoPedido(d, superUserId, "SUPERADMIN", id, "DESPACHADO"));
    }
    if (conCaja) {
      await pool.query(`INSERT INTO caja_sesiones (distribuidora_id, estado, saldo_inicial, abierta_at, abierta_por) VALUES (?, 'ABIERTA', 80000, ?, ?)`, [
        d,
        momento(0, 8, 0),
        superUserId,
      ]);
    }
    // ── Presupuestos ──
    if (await tiene("presupuestos", "presupuesto_items")) {
      const planes = [
        [comercios[6], 0, 10, "ABIERTO", "Reposición de fin de año"],
        [comercios[2], -5, 7, "ABIERTO", "Pedido mensual"],
        [null, -2, 3, "ABIERTO", "Kiosco del club"],
        [comercios[11], -14, 7, "ABIERTO", "Cotización bebidas"],
        [comercios[0], -20, 7, "ACEPTADO", null],
        [comercios[9], -25, 10, "NO_ACEPTADO", "Lista de limpieza"],
      ];
      for (const [c, dia, validez, estado, ref] of planes) {
        const items = rnd.varios(productos, rnd.entre(3, 7)).map((p) => ({ producto_id: p.id, cantidad: rnd.entre(2, 12), descuento_pct: rnd() < 0.3 ? 5 : 0 }));
        const p = await enFecha(momento(dia, 11), () =>
          svc.presupuestos.crear(d, preventistas[0], "ADMIN", {
            ...(c ? { cliente_comercio_id: c.id } : { cliente_nombre: "Club Atlético Barrio Norte", cliente_telefono: null }),
            referencia: ref,
            validez_dias: validez,
            items,
          }),
        );
        const fecha = fechaDia(dia);
        await pool.query(`UPDATE presupuestos SET fecha = ?, vence_el = ?, estado = ?, creado_por = ? WHERE id = ?`, [
          fecha,
          fechaDia(dia + validez),
          estado,
          rnd.uno(preventistas),
          p.id,
        ]);
      }
    }

    // ── Algunas bajas de stock (roturas) ──
    if (await tiene("stock_ajustes")) {
      for (const [sku, motivo, cant, dia] of [
        ["CER-1L", "ROTO", -2, -16],
        ["DDL-400", "VENCIDO", -3, -9],
      ]) {
        if (stock.get(porSku[sku].id) > 5) {
          await enFecha(momento(dia, 17), () => svc.deposito.ajustar(d, superUserId, { producto_id: porSku[sku].id, cantidad: cant, motivo }).catch(() => {}));
        }
      }
    }
    await this._avance(d, "Terminando…");
    return { productos: productos.length, comercios: comercios.length };
  }

  _cot(n) {
    let v = COTIZACIONES[0][1];
    for (const [dia, valor] of COTIZACIONES) if (n >= dia) v = valor;
    return v;
  }

  /**
   * Borrar la demo: deja la distribuidora vacía (sin artículos, comercios, proveedores,
   * pedidos ni movimientos). Solo si se cargó con la demo, y hay que confirmar con el nombre.
   * Borra también lo que se haya cargado encima. Los usuarios reales y la configuración quedan.
   */
  async borrar(distribuidoraId, confirmacion) {
    await this._exigir();
    const [[dist]] = await pool.query(
      `SELECT d.nombre_fantasia, dc.estado FROM distribuidoras d LEFT JOIN demo_cargas dc ON dc.distribuidora_id = d.id WHERE d.id = ?`,
      [distribuidoraId],
    );
    if (!dist) throw error(404, "Distribuidora no encontrada");
    if (!dist.estado) throw error(409, "Esta distribuidora no se cargó con la demo: no se borra nada.");
    if (dist.estado === "CARGANDO") throw error(409, "La demo se está cargando: esperá a que termine.");
    if (String(confirmacion || "").trim().toLowerCase() !== String(dist.nombre_fantasia).trim().toLowerCase()) {
      throw error(400, `Para confirmar escribí el nombre exacto: ${dist.nombre_fantasia}`);
    }
    // De lo que depende a lo principal; solo tablas que existan
    const orden = [
      "comprobantes_fiscales",
      "facturas_arca",
      "pedido_devoluciones",
      "cobranza_recordatorios",
      "envase_movimientos",
      "cheques",
      "banco_movimientos",
      "cuenta_corriente_movimientos",
      "reparto_rendiciones",
      "pedidos",
      "presupuestos",
      "comision_liquidaciones",
      "gasto_fijo_pagos",
      "gastos_fijos",
      "gastos",
      "caja_movimientos",
      "caja_sesiones",
      "proveedor_movimientos",
      "compras",
      "producto_proveedor",
      "proveedor_lista_precios",
      "proveedores",
      "stock_ajustes",
      "stock_movimientos",
      "stock_deposito",
      "traspasos",
      "lotes",
      "producto_envases",
      "envases",
      "producto_codigos",
      "precios_historial",
      "promociones",
      "papelera",
      "productos",
      "categorias",
      "cotizaciones_dolar",
      "comision_config",
      "clientes_comercios",
    ];
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const t of orden) {
        if (!(await existenTablas([t]))) continue;
        await conn.query(`DELETE FROM ${t} WHERE distribuidora_id = ?`, [distribuidoraId]);
      }
      await conn.query(`DELETE FROM users WHERE distribuidora_id = ? AND email LIKE 'demo-%@gestormayorista.invalid'`, [distribuidoraId]);
      await conn.query(
        `UPDATE distribuidora_settings SET logo_url = IF(logo_url LIKE '%/demo/logo.png', NULL, logo_url), banner_url = IF(banner_url LIKE '%/demo/banner.png', NULL, banner_url) WHERE distribuidora_id = ?`,
        [distribuidoraId],
      );
      await conn.query(`DELETE FROM demo_cargas WHERE distribuidora_id = ?`, [distribuidoraId]);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    return { borrada: true, distribuidora: dist.nombre_fantasia };
  }
}

module.exports = new DemoService();
