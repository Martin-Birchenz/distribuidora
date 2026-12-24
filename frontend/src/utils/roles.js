/** Secciones del panel interno habilitadas por rol (espejo de los permisos del backend). */
export const SECCIONES_POR_ROL = {
  SUPERADMIN: ["tablero", "preventa", "presupuestos", "pedidos", "comercios", "hoja-ruta", "camiones", "catalogo", "deposito", "cuentas-corrientes", "precios", "cheques", "banco", "caja", "rentabilidad", "comisiones", "facturacion", "inteligencia", "compras", "proveedores", "usuarios", "configuracion", "papelera", "auditoria", "suscripcion"],
  ADMIN: ["tablero", "preventa", "presupuestos", "pedidos", "comercios", "hoja-ruta", "camiones", "catalogo", "deposito", "cuentas-corrientes", "precios", "cheques", "banco", "caja", "rentabilidad", "comisiones", "facturacion", "inteligencia", "compras", "proveedores", "usuarios", "configuracion", "papelera", "auditoria", "suscripcion"],
  DEPOSITO: ["pedidos", "camiones", "hoja-ruta", "catalogo", "deposito", "compras", "proveedores", "inteligencia"],
  PREVENTISTA: ["preventa", "presupuestos", "cuentas-corrientes"],
  REPARTIDOR: ["hoja-ruta", "cuentas-corrientes"],
};

export const puedeVer = (role, seccion) =>
  (SECCIONES_POR_ROL[role] || []).includes(seccion);

export const esAdmin = (role) => role === "ADMIN" || role === "SUPERADMIN";

/** Primera sección disponible para el rol, usada como inicio del panel. */
export function rutaInicial(role) {
  const primera = (SECCIONES_POR_ROL[role] || [])[0];
  if (!primera || primera === "tablero") return "/app";
  return `/app/${primera}`;
}

/** El add-on de IA se informa en el login; el SuperAdmin en modo soporte lo ve siempre. */
export const tieneIA = (user) =>
  user?.role === "SUPERADMIN" || Boolean(user?.hasAiAddon);

/** Secciones que además requieren el add-on de IA contratado. */
export const SECCIONES_CON_IA = ["inteligencia"];

/** Igual que puedeVer, pero teniendo en cuenta el add-on de IA del usuario. */
export const puedeVerSeccion = (user, seccion) =>
  puedeVer(user?.role, seccion) && (!SECCIONES_CON_IA.includes(seccion) || tieneIA(user));
