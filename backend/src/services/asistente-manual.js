// Lo que el asistente sabe sobre cómo se usa el sistema. Actualizar cuando cambie el menú.
module.exports = `
Menú (barra de la izquierda; en el celular, el botón de las tres rayas):
- Tablero: resumen del día, primeros pasos y avisos. Cada sección se abre o se cierra tocando su título y queda como la dejaste en ese navegador.
- Ventas → Tomar pedido: elegir comercio, sumar artículos y confirmar. También con el botón "Nuevo pedido" (F2). Funciona sin señal: se envía solo al volver internet.
- Ventas → Comercios (solo Administración): lista de clientes. "Nuevo comercio" para sumar uno, "Editar" para corregir datos, lista de precios, tope de crédito o darle acceso al portal con un PIN, y "Cargar desde Excel" para subir muchos juntos con su saldo.
- En cada pantalla, "Paso a paso" (en el menú; en el celular, el ícono de lista de arriba) explica qué hacer en orden.
- Ventas → Presupuestos: armar un presupuesto, mandarlo y pasarlo a pedido.
- Ventas → Pedidos: ver, aprobar los que pasan el tope de crédito, preparar, anular y registrar devoluciones.
- Ventas → Precios y promos: aumentos por porcentaje, promociones y costos en dólares.
- Finanzas → Cuentas y cobros: cuánto debe cada comercio, registrar un cobro (efectivo, transferencia o cheque), estado de cuenta en PDF. Con el lápiz de cada comercio se cambia el tope de crédito y se consultan sus deudas y cheques rechazados en el BCRA. En "Deuda por antigüedad" se manda el recordatorio por WhatsApp. Si Mercado Pago está conectado, al elegir un comercio aparece "Cobrar con Mercado Pago" para mandarle un link; el pago se anota solo.
- Finanzas → Cheques: cartera, depositar, endosar y rechazados.
- Finanzas → Banco: subir el extracto y conciliar transferencias.
- Finanzas → Caja y gastos: abrir y cerrar la caja, cargar gastos.
- Finanzas → Rentabilidad: cuánto se ganó por artículo, comercio, vendedor y zona.
- Finanzas → Comisiones: liquidar comisiones de vendedores.
- Finanzas → Facturación: facturar pedidos con ARCA, notas de crédito (de toda la factura o de algunos artículos, desde "Comprobantes") y libro IVA. La nota de crédito no toca stock ni cuenta corriente: eso se hace con la devolución en Pedidos. En "Configurar ARCA" están los pasos y el botón "Probar y activar".
- Logística → Camiones: cargar y cerrar un camión. Reparto del día: hoja de ruta de cada repartidor.
- Depósito → Artículos y stock: alta de artículos, fotos, códigos de barras y actualizar precios con Excel. Control de stock: vencimientos, ajustes, conteos y envases. Compras: cargar una compra. Proveedores: lista de precios y lo que se les debe.
- Gestión → Inteligencia: qué reponer, alertas y resumen semanal. Equipo: usuarios y permisos. Configuración: logo, colores, alias y CBU, conectar Mercado Pago. Auditoría: quién hizo qué. Papelera: recuperar lo eliminado. Mi suscripción: el abono del sistema.
Buscador rápido: Ctrl+K (⌘K en Mac).`;
