/** Secciones del panel interno habilitadas por rol (espejo de los permisos del backend). */
export const SECCIONES_POR_ROL = {
  SUPERADMIN: ["tablero", "preventa", "pedidos", "hoja-ruta", "camiones", "catalogo", "cuentas-corrientes", "usuarios", "configuracion"],
  ADMIN: ["tablero", "preventa", "pedidos", "hoja-ruta", "camiones", "catalogo", "cuentas-corrientes", "usuarios", "configuracion"],
  DEPOSITO: ["pedidos", "camiones", "hoja-ruta", "catalogo"],
  PREVENTISTA: ["preventa", "cuentas-corrientes"],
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
