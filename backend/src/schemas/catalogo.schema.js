const { z } = require("zod");

const createCategoriaSchema = z.object({
  nombre: z.string().min(2, "El nombre es obligatorio").max(100).trim(),
  orden: z.coerce.number().int().default(0),
});

// Códigos de barras extra (caja, bulto, display): migración 013
const codigosExtraSchema = z
  .array(
    z.object({
      codigo: z
        .string()
        .trim()
        .min(3, "El código es muy corto")
        .max(32)
        .regex(/^[0-9A-Za-z-]+$/, "El código de barras solo lleva números o letras"),
      cantidad: z.coerce.number().int().min(1, "Cada lectura suma al menos 1").max(10000).default(1),
      descripcion: z.string().trim().max(40).nullable().optional(),
    }),
  )
  .max(10, "Hasta 10 códigos extra por artículo");

const createProductoSchema = z.object({
  categoria_id: z.coerce.number().int().positive().nullable().optional(),
  sku: z.string().min(1, "El SKU es obligatorio").max(60).trim(),
  nombre: z.string().min(2, "El nombre es obligatorio").max(180).trim(),
  marca: z.string().max(100).trim().nullable().optional(),
  unidad_venta: z.string().min(1).max(40).trim().default("Bulto"),
  image_url: z.string().url().max(255).nullable().optional().or(z.literal("")),
  precio_minorista: z.coerce.number().nonnegative(),
  precio_mayorista: z.coerce.number().nonnegative(),
  precio_especial: z.coerce.number().nonnegative(),
  costo_reposicion: z.coerce.number().nonnegative().default(0),
  stock_actual: z.coerce.number().int().default(0),
  stock_minimo: z.coerce.number().int().nonnegative().default(5),
  visible_en_web: z.boolean().default(true),
  // Código de barras (EAN), migración 009
  codigo_barras: z
    .string()
    .trim()
    .max(32)
    .regex(/^[0-9A-Za-z-]*$/, "El código de barras solo lleva números o letras")
    .nullable()
    .optional(),
  codigos: codigosExtraSchema.optional(),
  // Costo en dólares (migración 019); vacío = se compra en pesos
  costo_usd: z.coerce.number().min(0).max(99999999).nullable().optional(),
});

// Edición: solo los campos que vienen. Sin valores por defecto: con .partial() zod
// completaba stock_actual = 0, costo = 0, unidad "Bulto" y visible = true en cada edición.
const updateProductoSchema = z.object({
  categoria_id: z.coerce.number().int().positive().nullable().optional(),
  sku: z.string().min(1, "El SKU es obligatorio").max(60).trim().optional(),
  nombre: z.string().min(2, "El nombre es obligatorio").max(180).trim().optional(),
  marca: z.string().max(100).trim().nullable().optional(),
  unidad_venta: z.string().min(1).max(40).trim().optional(),
  image_url: z.string().url().max(255).nullable().optional().or(z.literal("")),
  precio_minorista: z.coerce.number().nonnegative().optional(),
  precio_mayorista: z.coerce.number().nonnegative().optional(),
  precio_especial: z.coerce.number().nonnegative().optional(),
  costo_reposicion: z.coerce.number().nonnegative().optional(),
  stock_actual: z.coerce.number().int().optional(),
  stock_minimo: z.coerce.number().int().nonnegative().optional(),
  visible_en_web: z.boolean().optional(),
  is_active: z.boolean().optional(),
  codigo_barras: createProductoSchema.shape.codigo_barras,
  codigos: codigosExtraSchema.optional(),
  costo_usd: createProductoSchema.shape.costo_usd,
});

const ajusteStockSchema = z.object({
  cantidad: z.coerce
    .number()
    .int()
    .refine((val) => val !== 0, "La cantidad no puede ser 0"),
  motivo: z.string().min(2).max(150).trim().optional(),
});

function parseNumeroFlexible(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  let s = String(val)
    .replace(/[$a-zA-Z\s]/g, "")
    .trim();
  if (!s) return fallback;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

function pickCol(row, aliases) {
  const normalizedEntries = Object.entries(row).map(([k, v]) => [
    String(k)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, ""),
    v,
  ]);
  for (const alias of aliases) {
    const cleanAlias = alias
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
    const found = normalizedEntries.find(([k]) => k === cleanAlias);
    if (found && found[1] !== undefined && String(found[1]).trim() !== "") {
      return found[1];
    }
  }
  return undefined;
}

const ALIAS_EXCEL = {
  sku: ["sku", "codigo", "cod", "codigoproducto", "id", "articulo_id"],
  nombre: ["nombre", "producto", "articulo", "descripcion", "detalle", "item"],
  marca: ["marca", "laboratorio", "fabricante", "linea"],
  categoria: ["categoria", "rubro", "familia", "seccion", "grupo"],
  unidad: ["unidad_venta", "unidad", "presentacion", "bulto", "empaque", "pack"],
  costo: ["costo", "costo_reposicion", "preciocosto", "compra"],
  mayorista: [
    "precio_mayorista",
    "mayorista",
    "preciocomercio",
    "comercio",
    "lista2",
    "precio2",
    "precio",
  ],
  minorista: [
    "precio_minorista",
    "minorista",
    "preciopublico",
    "publico",
    "lista1",
    "precio1",
  ],
  barras: ["codigo_barras", "codigodebarras", "codbarras", "barras", "ean", "ean13", "gtin", "upc"],
  // Código de la caja o el bulto (DUN-14) y cuántas unidades trae
  caja: ["codigo_caja", "codbarrascaja", "barras_caja", "ean_caja", "dun", "dun14", "codigo_bulto", "barras_bulto"],
  costo_usd: ["costo_usd", "costousd", "costo_dolar", "costo_dolares", "costo_u$s", "usd"],
  unidades_caja: ["unidades_caja", "unidades_por_caja", "uxcaja", "unidadesporcaja", "unidades_bulto", "unidades_por_bulto", "uxbulto"],
  especial: [
    "precio_especial",
    "especial",
    "preciodistribuidor",
    "lista3",
    "precio3",
  ],
  stock: [
    "stock_inicial",
    "stock",
    "stock_actual",
    "stockactual",
    "stockinicial",
    "cantidad",
    "cant",
    "existencia",
    "existencias",
    "disponible",
    "bultos",
    "unidades",
  ],
};

const textoOpcional = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .optional();

const numeroOpcional = z
  .number({ error: "Debe ser un número válido" })
  .nonnegative("No puede ser negativo")
  .optional();

/**
 * Normaliza una fila de Excel con nombres de columna libres.
 * Los campos ausentes quedan en `undefined` para que la importación
 * NO pise datos existentes (stock, costos, precios) que la planilla no trae.
 */
const excelProductoRowSchema = z.preprocess(
  (rawRow) => {
    if (!rawRow || typeof rawRow !== "object") return rawRow;
    const num = (aliases) => {
      const v = pickCol(rawRow, aliases);
      return v === undefined ? undefined : parseNumeroFlexible(v, NaN);
    };
    const stock = num(ALIAS_EXCEL.stock);
    return {
      SKU: pickCol(rawRow, ALIAS_EXCEL.sku),
      Nombre: pickCol(rawRow, ALIAS_EXCEL.nombre),
      Marca: pickCol(rawRow, ALIAS_EXCEL.marca),
      Categoria: pickCol(rawRow, ALIAS_EXCEL.categoria),
      Unidad_Venta: pickCol(rawRow, ALIAS_EXCEL.unidad),
      Costo_Reposicion: num(ALIAS_EXCEL.costo),
      Precio_Minorista: num(ALIAS_EXCEL.minorista),
      Precio_Mayorista: num(ALIAS_EXCEL.mayorista),
      Precio_Especial: num(ALIAS_EXCEL.especial),
      Stock: stock === undefined ? undefined : Math.round(stock),
      Codigo_Barras: pickCol(rawRow, ALIAS_EXCEL.barras),
      Codigo_Caja: pickCol(rawRow, ALIAS_EXCEL.caja),
      Unidades_Caja: num(ALIAS_EXCEL.unidades_caja),
      Costo_USD: num(ALIAS_EXCEL.costo_usd),
    };
  },
  z.object({
    SKU: z
      .union([z.string(), z.number()], {
        error: "Falta el código o SKU del producto",
      })
      .transform((v) => String(v).trim())
      .refine((v) => v.length > 0 && v.length <= 60, "SKU vacío o demasiado largo"),
    Nombre: textoOpcional.refine(
      (v) => v === undefined || (v.length >= 2 && v.length <= 180),
      "Nombre inválido",
    ),
    Marca: textoOpcional.refine((v) => v === undefined || v.length <= 100, "Marca demasiado larga"),
    Categoria: textoOpcional.refine(
      (v) => v === undefined || v.length <= 100,
      "Categoría demasiado larga",
    ),
    Unidad_Venta: textoOpcional.refine(
      (v) => v === undefined || v.length <= 40,
      "Unidad de venta demasiado larga",
    ),
    Costo_Reposicion: numeroOpcional,
    Precio_Minorista: numeroOpcional,
    Precio_Mayorista: numeroOpcional,
    Precio_Especial: numeroOpcional,
    Stock: z.number({ error: "Stock inválido" }).int().optional(),
    Codigo_Barras: z
      .union([z.string(), z.number()])
      .transform((v) => String(typeof v === "number" ? Math.round(v) : v).trim())
      .refine((v) => v.length <= 32, "Código de barras demasiado largo")
      .optional(),
    Codigo_Caja: z
      .union([z.string(), z.number()])
      .transform((v) => String(typeof v === "number" ? Math.round(v) : v).trim())
      .refine((v) => v.length <= 32, "Código de caja demasiado largo")
      .optional(),
    Unidades_Caja: z.number({ error: "Unidades por caja inválidas" }).int("Unidades por caja: número entero").min(1).max(10000).optional(),
    Costo_USD: z.number({ error: "Costo en dólares inválido" }).min(0).max(99999999).optional(),
  }),
);

module.exports = {
  codigosExtraSchema,
  createCategoriaSchema,
  createProductoSchema,
  updateProductoSchema,
  ajusteStockSchema,
  excelProductoRowSchema,
  pickCol,
  parseNumeroFlexible,
  ALIAS_EXCEL,
};
