/** Ayudas para cargar cheques en un cobro. */
export const BANCOS = [
  "Banco Nación",
  "Banco Provincia",
  "Banco Galicia",
  "Banco Santander",
  "BBVA",
  "Banco Macro",
  "Banco Credicoop",
  "Banco Patagonia",
  "Banco Ciudad",
  "Banco Supervielle",
  "Banco Comafi",
  "ICBC",
  "HSBC",
  "Banco Hipotecario",
  "Banco Entre Ríos",
  "Banco de Santa Fe",
  "Banco de Córdoba",
  "Banco del Chubut",
  "Banco Industrial",
  "Brubank",
];

const hoy = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
export const chequeVacio = () => ({ banco: "", numero: "", fecha_pago: hoy(), monto: "", es_echeq: false });

/** Cheques completos (los renglones vacíos no cuentan). */
export const chequesCompletos = (lista) =>
  lista.filter((c) => c.banco.trim() && c.numero.trim() && Number(c.monto) > 0).map((c) => ({ ...c, monto: Number(c.monto) }));
/** Renglones a medio cargar: tienen algo pero no todo. */
export const chequesIncompletos = (lista) =>
  lista.filter((c) => (c.banco.trim() || c.numero.trim() || c.monto) && !(c.banco.trim() && c.numero.trim() && Number(c.monto) > 0));
export const totalCheques = (lista) => chequesCompletos(lista).reduce((a, c) => a + c.monto, 0);

