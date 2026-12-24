/** Paso a paso de cada pantalla, por id de sección (los de utils/roles.js). Actualizar cuando cambie la pantalla. */
export const GUIAS = {
  tablero: {
    para: "Ver cómo viene el día y qué hay para resolver.",
    pasos: ["Mirá «Primeros pasos»: te dice qué falta para arrancar.", "Revisá las ventas y los pedidos que esperan tu aprobación.", "Abrí «Avisos del día» para ver lo pendiente y tocá cada aviso para resolverlo.", "Tocá el título de una sección para abrirla o cerrarla: queda como la dejaste."],
    siguiente: ["pedidos", "cuentas-corrientes"],
  },
  preventa: {
    para: "Tomar un pedido, en la calle o en la oficina.",
    pasos: ["Elegí el comercio. Si es nuevo, crealo ahí mismo.", "Buscá los artículos por nombre o escaneá el código, y poné las cantidades.", "Elegí cómo paga: cuenta corriente, contado al entregar o transferencia.", "Confirmá el pedido."],
    tips: ["Sin señal también funciona: el pedido queda guardado en el celular y se envía solo al volver internet.", "Si el comercio pasa su tope de crédito, el pedido queda esperando la aprobación de Administración."],
    siguiente: ["pedidos"],
  },
  presupuestos: {
    para: "Pasarle un precio a un comercio antes de venderle.",
    pasos: ["Creá el presupuesto y sumá los artículos.", "Mandáselo por WhatsApp.", "Cuando acepta, tocá «Pasar a pedido»."],
    siguiente: ["pedidos"],
  },
  pedidos: {
    para: "Seguir cada pedido desde que entra hasta que se entrega.",
    pasos: ["Tocá «Aprobar» en los que esperan por el tope de crédito.", "Tocá «Preparar» y armá el pedido.", "Elegí el camión, tocá «Despachar» y, cuando llegó, «Entregado».", "Si algo vuelve, cargá la devolución desde el pedido: ajusta el stock y la cuenta."],
    siguiente: ["camiones", "hoja-ruta", "facturacion"],
  },
  comercios: {
    para: "Tener los datos de tus clientes al día.",
    pasos: ["Si recién empezás, tocá «Cargar desde Excel» y subilos todos juntos con lo que ya te deben.", "Para sumar uno, tocá «Nuevo comercio».", "Para corregir un dato o cambiar el tope, tocá «Editar».", "Si tu plan incluye el portal, en «Editar» activalo y ponele un PIN: el comercio pide solo."],
    tips: ["Con el CUIT cargado podés facturarle y consultar sus deudas.", "El saldo no se edita: cambia con los pedidos y los cobros."],
    siguiente: ["preventa", "cuentas-corrientes"],
  },
  precios: {
    para: "Actualizar precios y armar promociones.",
    pasos: ["Para subir precios, elegí qué artículos y el porcentaje.", "Tocá «Ver cómo quedan», revisá y recién ahí confirmá.", "Las promociones se cargan una vez y se aplican solas al tomar pedidos."],
    siguiente: ["catalogo"],
  },
  "cuentas-corrientes": {
    para: "Cobrar y saber quién te debe.",
    pasos: ["Elegí el comercio.", "Poné el monto y cómo pagó, y registrá el cobro.", "Mandale el recibo por WhatsApp.", "En «Deuda por antigüedad» ves a quién reclamarle primero y le mandás el recordatorio."],
    siguiente: ["cheques", "caja"],
  },
  cheques: {
    para: "Saber qué cheques tenés y cuándo cobrarlos.",
    pasos: ["Los cheques entran solos al registrar un cobro con cheque.", "Cuando llega la fecha, marcá que lo depositaste.", "Si se lo das a un proveedor, endosalo.", "Si lo rechazan, marcalo: la deuda vuelve al comercio."],
    siguiente: ["banco"],
  },
  banco: {
    para: "Confirmar que las transferencias entraron de verdad.",
    pasos: ["Bajá el extracto de tu banco en Excel.", "Subilo con «Subir extracto».", "Revisá las coincidencias que propone el sistema y confirmalas."],
    siguiente: ["cuentas-corrientes"],
  },
  caja: {
    para: "Controlar el efectivo y los gastos.",
    pasos: ["A la mañana abrí la caja con el efectivo que hay.", "Cargá los gastos a medida que pasan.", "A la noche contá la plata y cerrá: el sistema te dice si falta o sobra."],
    siguiente: ["rentabilidad"],
  },
  rentabilidad: {
    para: "Saber cuánto ganaste de verdad.",
    pasos: ["Elegí las fechas.", "Mirá el resultado: ventas menos costos, gastos y pérdidas.", "Fijate qué artículos, comercios y vendedores dejan más."],
    tips: ["Si un artículo no tiene costo cargado, su ganancia sale inflada. Completalo en «Artículos y stock»."],
    siguiente: ["precios"],
  },
  comisiones: {
    para: "Calcular y pagar lo que le toca a cada vendedor.",
    pasos: ["Configurá el porcentaje de cada vendedor.", "Elegí el período y revisá el cálculo.", "Liquidá y registrá el pago."],
    siguiente: ["caja"],
  },
  facturacion: {
    para: "Hacer facturas electrónicas de ARCA.",
    pasos: ["La primera vez, seguí los pasos de «Configurar ARCA» y tocá «Probar y activar».", "En «Para facturar» elegí los pedidos y emití.", "Mandá el PDF por WhatsApp.", "Si una salió mal o te devolvieron algo, hacé la nota de crédito desde «Comprobantes»: de toda la factura o de algunos artículos.", "A fin de mes, bajá el libro IVA para tu contador."],
    siguiente: ["comercios"],
  },
  camiones: {
    para: "Saber qué sale y qué vuelve en cada camión.",
    pasos: ["En «Pedidos», asigná el camión a cada pedido.", "Imprimí la hoja de carga y cargalo.", "Tocá «Despachar camión» cuando sale.", "Cuando vuelve, entrá a «Cierre»: marcá cada pedido como entregado, reprogramado o anulado, y controlá la plata."],
    siguiente: ["hoja-ruta"],
  },
  "hoja-ruta": {
    para: "Hacer el reparto del día, parada por parada.",
    pasos: ["Tocá «Abrir en Google Maps» para ver cómo llegar a cada parada.", "Al entregar, tocá «Entregado».", "Si te paga, cargá el cobro ahí mismo. Si devuelve cajones o botellas, tocá «Envases».", "Al volver, tocá «Cerrar / Rendir Reparto» y contá la plata que trajiste."], tips: ["Lo que no pudiste entregar, dejalo sin marcar y avisá: se reprograma al cerrar el camión."],
    siguiente: ["cuentas-corrientes"],
  },
  catalogo: {
    para: "Tener los artículos, precios y stock al día.",
    pasos: ["Si recién empezás, subí tu lista con «Importar Excel».", "Para sumar uno, creá el artículo con su costo y sus precios.", "Para corregir el stock, usá el ajuste: queda anotado el motivo."],
    tips: ["Podés subir el Excel de nuevo para actualizar precios: lo que no venga en la planilla no se toca."],
    siguiente: ["deposito", "precios"],
  },
  deposito: {
    para: "Cuidar la mercadería.",
    pasos: ["Mirá qué está por vencer y vendelo primero.", "Anotá roturas y faltantes.", "Cada tanto hacé un conteo para comparar con lo real.", "Controlá los envases que deben los comercios."],
    siguiente: ["compras"],
  },
  compras: {
    para: "Cargar lo que le comprás a cada proveedor.",
    pasos: ["Tocá «Nueva compra» y elegí el proveedor.", "Cargá los artículos con cantidad y costo.", "Cuando llega la mercadería, recibila: sube el stock y la deuda con el proveedor."],
    siguiente: ["proveedores"],
  },
  proveedores: {
    para: "Tener ordenadas las listas y las deudas con tus proveedores.",
    pasos: ["Creá el proveedor.", "Subí su lista de precios para actualizar tus costos.", "Cuando le pagás, registralo en su cuenta."],
    siguiente: ["compras"],
  },
  inteligencia: {
    para: "Ver qué comprar y a qué prestarle atención.",
    pasos: ["Mirá qué conviene reponer y en qué cantidad.", "Revisá las alertas, como los comercios que dejaron de comprar.", "Una vez por semana, mirá el resumen semanal."],
    siguiente: ["compras"],
  },
  usuarios: {
    para: "Darle a cada uno su propio acceso.",
    pasos: ["Creá un usuario por persona y elegí su rol.", "Pasale el email y la clave que te muestra el sistema.", "Si hace falta, cambiá sus permisos.", "Si alguien se va, desactivalo."],
    tips: ["No compartan usuarios: así «Auditoría» te dice quién hizo cada cosa."],
    siguiente: ["auditoria"],
  },
  configuracion: {
    para: "Poner los datos de tu distribuidora.",
    pasos: ["Cargá tu nombre, logo y colores.", "Completá el WhatsApp de pedidos y tu alias o CBU: salen en los comprobantes.", "Si querés cobrar con link, conectá tu Mercado Pago."],
    siguiente: ["usuarios"],
  },
  auditoria: {
    para: "Saber quién hizo cada cosa.",
    pasos: ["Buscá por persona, pedido o artículo.", "Elegí las fechas para acotar.", "Si alguien eliminó algo por error, recuperalo desde «Papelera»."],
    siguiente: ["papelera"],
  },
  papelera: { para: "Recuperar lo que se eliminó por error.", pasos: ["Buscá en la lista lo que se eliminó.", "Tocá «Restaurar» y vuelve a su lugar."] },
  suscripcion: { para: "Ver tu plan y pagar el sistema.", pasos: ["Fijate cuándo vence y cuánto es.", "Transferí al alias que figura.", "Avisá con «Ya transferí» para que lo acrediten."] },
};
