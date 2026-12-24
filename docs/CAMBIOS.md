# Registro de cambios

## Etapa 1: seguridad y flujos críticos (rama `mejora/etapa-1-seguridad-y-flujos`)

### Seguridad
| Cambio | Archivo(s) |
|---|---|
| `authenticate` rechaza tokens de comercios B2B y roles desconocidos. Los tokens del personal llevan `type: "STAFF"`, y los emitidos antes siguen siendo válidos. | `middlewares/auth.middleware.js`, `services/auth.service.js` |
| Rate limiting en memoria: login (10 cada 15 min), PIN del portal (5 cada 15 min), pedidos web (20 por hora por IP) e IA (60 por hora por distribuidora). | `middlewares/rateLimit.middleware.js` |
| El login ya no revela si un email existe o está deshabilitado y tarda lo mismo en ambos casos. El login por PIN acepta el CUIT con o sin guiones. | `services/auth.service.js` |
| Cabeceras de seguridad, sin `x-powered-by`, límite de 1 MB por request y 404 JSON para rutas inexistentes. | `app.js` |
| CORS: `FRONTEND_URL` acepta varias URL. Con `VERCEL_PREVIEW_PREFIX` se restringen los previews de Vercel. | `app.js` |
| SSL de MySQL con verificación de certificado si se configura `DB_SSL_CA`. | `config/db.js` |
| El servidor no arranca sin las variables obligatorias. | `server.js` |
| El add-on de IA se exige en el backend (402 si no está contratado). | `middlewares/tenant.middleware.js` |
| La subida de Excel solo acepta .xlsx/.xls/.csv. | `routes/internal.routes.js` |
| Se quitaron `cloudinary` y `multer-storage-cloudinary` (vulnerables y sin uso). `node_modules` dejó de estar versionado. | `package.json` |

### Reglas de negocio
| Cambio | Archivo(s) |
|---|---|
| Preventista y portal B2B aplican **siempre la lista del comercio**. Solo ADMIN/SUPERADMIN pueden elegir otra. | `controllers/pedido.controller.js`, `services/pedido.service.js` |
| Un invitado del portal compra a precio minorista, debe dejar nombre y teléfono y no puede usar cuenta corriente. | `controllers/pedido.controller.js` |
| El catálogo público muestra **un solo precio** según quién mira, sin costos ni otras listas. | `services/catalogo.service.js` |
| Máquina de estados de pedidos. ENTREGADO y CANCELADO son estados finales. Cancelar un despachado requiere ADMIN, y el repartidor solo marca entregas. | `services/pedido.service.js` |
| Renglones repetidos del mismo producto se unifican en el pedido. | `services/pedido.service.js` |
| Devoluciones y cobros en calle escriben la cuenta corriente con las mismas columnas que el resto del sistema. | `services/devolucion.service.js`, `services/reparto.service.js` |
| Un cobro en calle no puede imputarse a un pedido de contado. | `services/reparto.service.js` |
| La rendición del camión espera el contado entregado **más** los cobros de cuenta corriente hechos en la calle. | `services/reparto.service.js` |
| La hoja de ruta usa los estados reales (`CONFIRMADO`, `EN_PREPARACION`, `DESPACHADO`). | `services/reparto.service.js` |
| La importación de Excel actualiza solo las columnas presentes, valida que un producto nuevo tenga nombre y precio, y devuelve los errores por fila. Además importa marca y costo. | `services/catalogo.service.js`, `schemas/catalogo.schema.js` |
| La actualización de precios con IA se valida y se aplica en una sola transacción. | `routes/internal.routes.js`, `services/catalogo.service.js` |
| Se registra auditoría de pedidos, estados, cobranzas, cobros en calle, devoluciones, stock, importaciones, precios, clientes, camiones y rendiciones. | `services/audit.service.js` |
| En el tablero, "stock crítico" usa el `stock_minimo` de cada producto, y las ventas excluyen los pedidos retenidos por crédito. | `services/dashboard.service.js` |
| **Facturación ARCA simulada desactivada:** responde 501 y no escribe comprobantes. | `services/arcaFacturacion.service.js` |

### Frontend
| Cambio | Archivo(s) |
|---|---|
| La preventa envía `cliente_comercio_id` / `lista_aplicada`: **la toma de pedidos vuelve a funcionar**. | `PreventaPage.jsx` |
| El portal llama a `/login-comercio`, recarga los precios al iniciar o cerrar sesión, vence la sesión a las 23 h, aplica el pedido mínimo y muestra alias/CBU al pagar por transferencia. | `PortalTiendaPage.jsx` |
| El portal aplica los colores, el logo y el nombre de la distribuidora (Modo Camaleón). | `PublicB2BLayout.jsx` |
| Menú y rutas filtrados por rol. Cada rol entra a su primera sección. | `App.jsx`, `InternalLayout.jsx`, `utils/roles.js` |
| "Volver a SuperAdmin" sale del modo soporte. | `InternalLayout.jsx` |
| Notificaciones (toasts) en lugar de `alert()`, y un modal para asignar camión en lugar de `prompt()`. | `components/ToastProvider.jsx`, páginas internas |
| Acción "Preparar" (EN_PREPARACION). Aprobar crédito y cancelar despachados se muestran solo a ADMIN. | `PedidosDepositoPage.jsx` |
| En la hoja de ruta, "Registrar cobro" aparece solo para pedidos en cuenta corriente o comercios con deuda. | `HojaRutaPage.jsx` |
| Las funciones de IA se ocultan si la distribuidora no tiene el add-on. | `PreventaPage.jsx`, `CatalogoPage.jsx` |
| La landing ya no promete facturación ARCA ni un chatbot de WhatsApp que no existen. | `LandingPage.jsx` |
| Se quitó código muerto (`TenantContext`, `App.css`, la copia del cliente axios en el backend). ESLint queda sin errores. | — |

### Verificación
- `backend`: 40 tests (`npm test`) sobre permisos, pedidos, estados, cuenta corriente, Excel, rendición y facturación.
- `frontend`: `npm run lint` sin errores y `npm run build` correcto.
- CI en GitHub Actions (`.github/workflows/ci.yml`).

### Contrastado con el respaldo de producción (10/12/2026)
- Todas las columnas que usa el backend existen en la base. Los nombres que quedaron afuera del barrido son alias de las consultas.
- Se confirma que **devoluciones y cobros en calle fallaban antes de esta etapa**: escribían `saldo_resultante`, `concepto` y `registrado_por`, columnas que no existen.
- `users.role` no tiene `REPARTIDOR`: se agrega con `backend/db/migrations/001_rol_repartidor.sql`, que todavía no se aplicó.
- **Datos inconsistentes:** los dos pedidos cargados por el bot de WhatsApp externo (`origen = WHATSAPP_IA`) nunca debitaron la cuenta corriente, y cancelar PED-0826561 igual acreditó $33.500 a Autoservicio La Esquina. Desde ahora, al cancelar o devolver solo se revierte lo que el pedido efectivamente debitó (`services/cuentaCorrienteHelpers.js`). El saldo actual de ese comercio **no se corrigió**: decidirlo queda a cargo del dueño (las consultas 4 y 5 de `verificar_esquema.sql` lo muestran).
- Se versionó `backend/db/schema.sql` (solo estructura).

### Sin verificar (requiere la base real)
Los tests usan una base simulada: verifican el SQL que se emite, no que la base lo acepte. Antes de desplegar:
1. Correr `backend/db/verificar_esquema.sql` en producción: el primer resultado debe devolver **0 filas**.
2. Confirmar que los ENUM incluyen los valores listados en ese script, sobre todo `NOTA_CREDITO_DEVOLUCION` y `CREDITO_PAGO` en `cuenta_corriente_movimientos.tipo`, y `REPARTIDOR` en `users.role` si se va a usar.
3. Revisar los comprobantes que haya generado la facturación simulada (consulta 3 del script).
4. Probar en un entorno de prueba: crear un pedido desde preventa, iniciar sesión como comercio en el portal y hacer un pedido, hacer una devolución y un cobro en calle.

### Pendiente conocido
- `xlsx` (SheetJS en npm) tiene vulnerabilidades sin parche en npm. Mitigado: solo ADMIN sube archivos, con un máximo de 10 MB y 5000 filas. Se reemplaza en la etapa 2.
- El rate limiting vive en memoria: con más de una instancia del backend hace falta Redis.
- La numeración de pedidos sigue siendo aleatoria. Para hacerla correlativa por distribuidora hace falta una migración (etapa 2).

## Etapa 2: operación (rama `mejora/etapa-2-operacion`, parte de la etapa 1)

No requiere cambios en la base de datos.

| Cambio | Archivo(s) |
|---|---|
| **Pantalla Equipo**: alta de usuarios con contraseña generada, edición, cambio de rol, reseteo de contraseña y activación o desactivación. | `UsuariosPage.jsx`, `services/usuario.service.js` |
| Se respeta el **cupo de preventistas del plan** (`max_preventistas`), que antes no se aplicaba. | `services/usuario.service.js` |
| Siempre queda al menos un administrador activo, y nadie puede desactivarse ni cambiarse el rol a sí mismo. | `services/usuario.service.js` |
| Solo se ofrecen los roles que admite la base: Repartidor aparece recién cuando se aplica `migrations/001`. | `services/usuario.service.js` |
| Desactivar a un usuario o cambiarle el rol tiene **efecto inmediato**, aunque su sesión siga vigente. | `middlewares/tenant.middleware.js` |
| **Pantalla Configuración**: nombre comercial, logo, colores con vista previa en vivo, WhatsApp, alias, CBU, titular, pedido mínimo y enlace de la tienda. | `ConfiguracionPage.jsx`, `services/configuracion.service.js` |
| El **pedido mínimo** se exige también en el servidor. | `controllers/pedido.controller.js` |
| **Numeración correlativa** de pedidos por distribuidora (P-000001, P-000002…), sin duplicados entre pedidos simultáneos. Los números anteriores no cambian. | `services/pedido.service.js` |

**Verificación:** 56 tests del backend, lint y build del frontend, y revisión visual de Equipo y Configuración en escritorio y celular (con datos simulados).

## Etapa 3: rediseño "Industrial contable" (D+F) (rama `mejora/etapa-3-rediseno`, parte de la etapa 2)

Diseño elegido en el lienzo de opciones: la estructura de un sistema de mostrador (D) con el carácter de una planilla contable (F).

| Cambio | Archivo(s) |
|---|---|
| Tema `.tema-df`: paleta neutra de planilla, azul tinta como color principal y naranja solo para alertas. Tipografías IBM Plex Sans/Mono y Archivo Narrow incluidas en el proyecto (no dependen de Google). | `styles/index.css` |
| Tablas tipo libro: doble regla en los encabezados y en los totales, cebrado y cifras en tipografía de máquina. | `styles/index.css` |
| Nuevo layout: barra superior de módulos según el rol, menú en celular y barra de estado con conexión real y usuario. El atajo **F2** abre la toma de pedido. | `layouts/InternalLayout.jsx` |
| **Pedidos:** grilla contable (fecha, comprobante, zona, condición, importe, situación) con totales al pie. Estados en castellano, el próximo paso a la vista, el resto en "Más" y fichas en el celular. | `PedidosDepositoPage.jsx`, `components/ui.jsx` |
| **Cuentas corrientes:** movimientos en formato libro mayor (Debe, Haber, Saldo). El rojo queda solo para comercios que pasan su límite. | `CuentasCorrientesPage.jsx` |
| Tablero, Preventa, Reparto, Catálogo, Equipo y Configuración adaptados: botones, cifras y uso de colores. | páginas internas |
| Login y consola SuperAdmin con el mismo estilo. | `LoginPage.jsx`, `SuperAdminDashboard.jsx` |
| Formato y etiquetas compartidas (montos, fechas, estados, condiciones, orígenes). | `utils/formato.js`, `utils/estilos.js` |

El portal B2B y la landing conservan su estilo: el portal usa la marca de cada distribuidora.

**Verificación:** lint y build sin errores, 56 tests del backend, y capturas de las 10 pantallas en escritorio y celular con datos de tu respaldo. También se probaron el menú "Más", el atajo F2 y el libro mayor de una cuenta corriente.

## Etapa 4: preventa sin conexión (rama `mejora/etapa-4-preventa-offline`, parte de la etapa 3)

| Cambio | Archivo(s) |
|---|---|
| **App instalable** (manifiesto, íconos, service worker): abre sin señal con la última versión guardada. Nunca guarda respuestas de la API. | `public/sw.js`, `public/manifest.webmanifest`, `main.jsx`, `vercel.json` |
| La preventa guarda **catálogo y comercios** en el celular cada vez que hay señal. Sin señal, trabaja con esa copia y avisa de qué fecha es. Al volver la señal, la actualiza sola. | `PreventaPage.jsx`, `utils/offlineStore.js` |
| **Bandeja de salida:** sin señal, o si se corta durante el envío, el pedido queda en el celular con la hora real de la toma. Se envía solo al volver la conexión, cada minuto o con "Enviar ahora". | `utils/sincronizacion.js`, `hooks/useBandejaPedidos.js`, `components/BandejaPedidos.jsx` |
| Si al llegar el servidor lo rechaza (sin stock, comercio inactivo), el pedido **no se pierde**: queda en rojo con el motivo, para reintentarlo o descartarlo. | `components/BandejaPedidos.jsx` |
| La barra de estado muestra los pedidos sin enviar y los que tienen error. Cada pedido de la bandeja es del usuario que lo tomó. | `layouts/InternalLayout.jsx` |
| **Sin duplicados:** cada pedido lleva una referencia única (`client_ref`). Si se reenvía la misma, el servidor devuelve el pedido existente sin volver a cargarlo. | `services/pedido.service.js`, `schemas/pedido.schema.js` |
| Las notas del pedido dejan constancia: "[Tomado sin conexión 13/12 10:42]". | `controllers/pedido.controller.js` |

**Requiere aplicar `backend/db/migrations/002_pedidos_referencia_offline.sql`** para tener la protección contra duplicados. Agrega una columna opcional y no toca datos. Sin la migración todo funciona igual, salvo esa protección.

**Verificación:** 60 tests del backend (4 nuevos: referencia, reenvío sin duplicar, reintentos simultáneos y referencia inválida). Prueba de punta a punta en un navegador real con la versión de producción:
1. Abrir con señal.
2. Cortar la señal y recargar: la app abre con el catálogo guardado.
3. Tomar un pedido sin señal: queda en la bandeja.
4. Volver a dar señal: se envía una sola vez, con su referencia y la hora de la toma.

También se probó el rechazo del servidor (el pedido queda marcado con el motivo).

## Etapa 5: control de camiones (rama `mejora/etapa-5-camiones`, parte de la etapa 4)

Nueva pantalla **Camiones** (Administración y Depósito) que cubre el día completo de cada camión.

| Cambio | Archivo(s) |
|---|---|
| **Carga:** por camión, la lista consolidada de lo que falta subir y los remitos, con hoja de carga imprimible. | `pages/internal/CamionesPage.jsx`, `services/camion.service.js` |
| **Despachar camión:** pasa a "Despachado" todos los pedidos listos del camión de una vez (con confirmación). Si alguno falla, se informa cuál y por qué; los demás salen igual. | `POST /internal/reparto/camiones/despachar` |
| **Cierre:** cada pedido que quedó en la calle se marca como entregado, reprogramado o anulado. No se puede confirmar con pedidos sin resolver. | `POST /internal/reparto/camiones/cerrar` |
| **Reprogramar** (nuevo paso Despachado → Confirmado): el pedido vuelve al depósito, queda sin camión y conserva el stock reservado y la deuda. Lo pueden hacer Depósito y Administración; anular un pedido despachado sigue siendo solo de Administración. | `services/pedido.service.js` |
| **Control de mercadería:** el sistema calcula lo que tiene que volver (lo no entregado), el depósito carga lo contado y ve la diferencia al instante. | `CamionesPage.jsx` |
| Cada despacho y cierre queda en la auditoría, con **una línea por faltante o sobrante** (producto, esperado, contado). Se ven en la actividad reciente del Tablero. | `routes/internal.routes.js` |
| Corrección: el detalle de auditoría se recortaba a 500 caracteres, pero la columna admite 255; los registros largos se perdían. | `services/audit.service.js` |

No requiere migraciones. Los faltantes y sobrantes **no ajustan el stock solos**: quedan registrados para que alguien decida (puede ser un error de conteo).

**Verificación:** 69 tests del backend (8 nuevos: listado por camión, permisos, despacho en bloque, cierre incompleto rechazado, cierre con faltante, depósito sin permiso para anular, repartidor sin permiso para reprogramar, conteo negativo). Recorrido completo de la pantalla en navegador, en computadora y celular: despachar, resolver pedidos, contar, confirmar y ver el resumen.

## Etapa 6: paginación y búsqueda en el servidor (rama `mejora/etapa-6-paginacion`, parte de la etapa 5)

| Cambio | Archivo(s) |
|---|---|
| **Pedidos:** antes la pantalla mostraba solo los últimos 200 y los más viejos no se podían ver. Ahora se pagina de a 50 con "Anterior / Siguiente" y se llega a todos. | `services/pedido.service.js`, `PedidosDepositoPage.jsx` |
| **Búsqueda de pedidos** por número o comercio, y **rango de fechas** (desde / hasta), resueltos en el servidor. | ídem |
| Los totales del pie (cantidad, comercios, importe sin anulados) son de **todo lo filtrado**, no solo de la página que se ve. | ídem |
| **Artículos:** paginado de a 50, búsqueda en el servidor y filtros "Stock bajo" y "Sin stock". | `services/catalogo.service.js`, `CatalogoPage.jsx` |
| La búsqueda trata `%` y `_` como texto (antes funcionaban como comodines). | `utils/paginacion.js` |
| El listado de pedidos trae el camión asignado (la tarjeta de celular lo mostraba, pero nunca llegaba). | `services/pedido.service.js` |
| Componente `Paginador` compartido. | `components/ui.jsx` |

**Compatibilidad:** sin el parámetro `pagina`, los listados responden igual que antes. La preventa sin señal sigue recibiendo el catálogo completo.

**Opcional:** `backend/db/migrations/003_indice_pedidos_fecha.sql` agrega un índice por fecha para que la lista de pedidos siga rápida con muchos registros. Solo agrega un índice; no toca datos.

**Verificación:** 75 tests del backend (6 nuevos). Prueba en navegador, en computadora y celular, con 123 pedidos simulados: paso de página, búsqueda, fechas y filtros de stock.

## Etapa 7: reemplazo de la librería de Excel (rama `mejora/etapa-7-excel`, parte de la etapa 6)

`xlsx` (SheetJS 0.18.5) tenía dos vulnerabilidades altas sin parche en npm (prototype pollution y ReDoS) y procesaba los archivos que suben los usuarios. La versión corregida solo se distribuye fuera de npm.

| Cambio | Archivo(s) |
|---|---|
| Lectura de `.xlsx` con `read-excel-file` (mantenida, sin vulnerabilidades conocidas). | `utils/planilla.js` |
| Lector propio de `.csv`: separador `;`, `,` o tabulación, comillas, y acentos tanto en UTF-8 como en Windows-1252 (lo que guarda Excel en Windows). | ídem |
| La plantilla de descarga se arma sin librería de escritura (con `fflate`, sin dependencias). Encabezado en negrita, anchos de columna y primera fila fija. | ídem, `catalogo.controller.js` |
| Se mantiene todo lo anterior: primera hoja con datos, valores de fórmulas, filas vacías y de TOTAL ignoradas, errores con número de fila. | `catalogo.service.js` |
| **Cambio de comportamiento:** los `.xls` (Excel 97-2003) ya no se importan; se rechazan con instrucciones para guardarlos como `.xlsx`. Leer ese formato binario viejo era justamente la parte más expuesta. | `utils/planilla.js` |

`npm audit --omit=dev` del backend: **0 vulnerabilidades** (antes 1 alta).

**Verificación:** 83 tests (8 nuevos) con archivos reales: un Excel guardado por LibreOffice (portada, fórmulas, formato de miles, acentos, fila TOTAL), un `.xls` y un CSV de Windows con `;`. La plantilla generada abre bien en LibreOffice y openpyxl. No se probó en Microsoft Excel.

## Etapa 8: identidad visual (rama `mejora/etapa-8-identidad`, parte de la etapa 7)

Marca propia en lugar del camión genérico de banco de imágenes: **bultos apilados como un gráfico que sube, sobre la doble raya contable**, con el bulto de arriba en naranja. Originales en `docs/marca/` (`lamina.png` muestra cómo se ve en cada lugar).

| Cambio | Archivo(s) |
|---|---|
| Favicon nuevo: `.ico` (16, 32 y 48 px; el de 16 está dibujado píxel por píxel para que se lea en la pestaña) y `.svg`. | `public/favicon.ico`, `public/favicon.svg`, `index.html` |
| Íconos de app (PWA, Android e iPhone) con la marca, incluido el recorte redondo de Android. | `public/icono-*.png`, `public/apple-touch-icon.png` |
| Logo en la barra del sistema, el login, la consola SuperAdmin y la landing (encabezado y pie). | `components/Marca.jsx` y pantallas |
| `Distribuidora-Logo3.png` y `logo-distribuidoras.webp` conservan el nombre pero ahora tienen la marca nueva, por si algo de afuera (por ejemplo el bot) las enlaza. | `public/` |
| Se borraron imágenes de plantilla que no se usaban: `react.svg`, `vite.svg`, `hero.png`, `icons.svg`. | — |
| Barra superior: desde que se sumó Camiones, en pantallas de 1024 a 1280 px los módulos se pisaban con el nombre de la distribuidora. Ahora, debajo de 1280 px los módulos van al menú, y arriba de eso la barra es un poco más compacta. | `layouts/InternalLayout.jsx` |
| Caché de la app instalada actualizada (`gm-v2`) para que tome los íconos nuevos. | `public/sw.js` |

El logo propio que cada distribuidora carga en Configuración (portal B2B) no cambia.

**Verificación:** lint y build OK; barra revisada a 1024, 1280, 1366, 1440, 1536 y 1600 px sin superposición; favicon e íconos servidos con el tipo correcto.

## Etapa 9: comprobantes en PDF y envío por WhatsApp (rama `mejora/etapa-9-pdf`, parte de la etapa 8)

| Cambio | Archivo(s) |
|---|---|
| **Remito** rediseñado (A4 y ticket 80 mm): datos de la distribuidora, caja "X · documento no válido como factura", tabla tipo libro, firmas, marca de agua si está anulado. El ticket ahora crece con la cantidad de artículos (antes tenía alto fijo y se cortaba). | `services/documentosPdf.service.js`, `utils/pdf.js` |
| **Recibo de cobro** (nuevo): importe en números y en letras, forma de pago, referencia, saldo anterior y posterior. Se ofrece apenas se registra un cobro y desde cada pago del historial. | ídem, `CuentasCorrientesPage.jsx` |
| **Estado de cuenta** (nuevo): período (últimos 90 días por defecto), saldo inicial, Debe / Haber / Saldo, límite y crédito disponible, y alias/CBU para transferir si están cargados en Configuración. | ídem |
| **Envío por WhatsApp:** abre el chat del comercio con el mensaje escrito y un enlace al PDF. El enlace va firmado, vence a los 30 días y no sirve para ver otro documento. Si el teléfono no se puede interpretar, WhatsApp pide elegir el contacto. | `utils/enlaceDocumento.js`, `routes/documentos.routes.js` |
| Tipografías del sistema (IBM Plex, Archivo Narrow) embebidas en los PDF, con sus licencias OFL. | `backend/assets/fonts/` |
| Corrección: después de registrar un cobro, el aviso "Recibo emitido" se borraba enseguida y nunca se veía. | `CuentasCorrientesPage.jsx` |

**Permisos:** recibos y estados de cuenta, Administración, Preventa y Reparto (no Depósito). Remitos, todo el personal, como antes.

**Configuración opcional:** `PUBLIC_API_URL` en el backend, si la dirección pública del backend no es la que recibe los pedidos (ver `.env.example`).

**Verificación:** 91 tests (8 nuevos: importe en letras, teléfonos, firma y vencimiento de enlaces, permisos, descarga pública). Flujo completo en navegador (computadora y celular): cobro → ver recibo → enviar por WhatsApp.

## Etapa 10: inteligencia comercial (rama `mejora/etapa-10-ia`, parte de la etapa 9)

Nueva pantalla **Inteligencia** (con el add-on de IA contratado). Las cifras y sugerencias salen de los datos con reglas explícitas; la IA solo redacta el resumen a partir de esas cifras.

| Cambio | Archivo(s) |
|---|---|
| **Reposición:** por artículo, venta diaria, días que alcanza el stock y cuánto pedir = venta diaria × (demora del proveedor + días a cubrir) + stock mínimo − stock. Prioridad urgente / pronto / mínimo, costo estimado de la compra, lista imprimible y "mercadería quieta" (stock sin ventas = plata inmovilizada). Parámetros ajustables. | `services/inteligencia.service.js`, `InteligenciaPage.jsx` |
| **Alertas:** cliente habitual que dejó de comprar (más del doble de su frecuencia), caída de compras de 50% o más, pedido de más de 3 veces el promedio del cliente, límite de crédito excedido, deuda sin pagos hace más de 45 días, **precios por debajo del costo**, stock negativo y pedidos esperando aprobación hace más de un día. Cada una con un botón que lleva adonde se resuelve. | ídem |
| **Resumen semanal:** ventas, pedidos, ticket promedio, cobranzas y deuda en la calle contra la semana anterior; más vendidos y mejores clientes; y un texto de la IA con 2 o 3 acciones para la semana. Se le pasan solo las cifras y se le pide no inventar. Sin clave de IA, las cifras se ven igual. | ídem, `aiParser.service.js` |
| Modelo de Gemini configurable con `GEMINI_MODEL` (por defecto el que ya usaba el sistema). | `.env.example` |

**Permisos:** resumen y alertas, Administración; reposición también Depósito. Sin el add-on, la sección no aparece y la API responde 402.

**Verificación:** 95 tests (4 nuevos con los cálculos de reposición, cada tipo de alerta, el resumen con y sin IA, y permisos). Pantallas revisadas en computadora y celular. El texto de la IA no se pudo probar contra Gemini desde acá (sin clave): se probó con un redactor simulado.

## Etapa 11: preparación comercial (rama `mejora/etapa-11-comercial`, parte de la etapa 10)

| Cambio | Archivo(s) |
|---|---|
| **Primeros pasos** en el Tablero de cada distribuidora nueva: datos y cobro, artículos, comercios, equipo, primer pedido y (si tiene portal) un comercio con acceso web. Se calculan con los datos reales, se tachan solos y la tarjeta desaparece al completarse (o con "Ocultar"). | `services/onboarding.service.js`, `components/PrimerosPasos.jsx` |
| **Tu plan** en Configuración: qué incluye (portal, IA) y preventistas usados sobre el cupo. | ídem, `ConfiguracionPage.jsx` |
| **Consola SuperAdmin con métricas:** totales de la plataforma en 30 días (activas, nuevas, en riesgo, pedidos, vendido por los clientes); por distribuidora: salud (activa / nueva / en riesgo / inactiva / suspendida), último pedido, pedidos de 30 días con tendencia y por canal, vendido, avance del alta y qué le falta, uso de IA, cupo de preventistas editable y aviso si lo excede. Filtros por salud. | `services/superadmin.service.js`, `SuperAdminDashboard.jsx` |
| El add-on de IA se activa o quita desde la consola (antes solo se podía al crear la distribuidora). | `SuperAdminDashboard.jsx` |
| Cada uso de la IA queda auditado (`IA_PEDIDO_WHATSAPP`, `IA_SUGERIR_PRECIOS`, `IA_RESUMEN_SEMANAL`) para medir el uso real. | `routes/internal.routes.js` |

**Lo que no hay:** importes de abonos ni facturación de MB Software a sus clientes. Para mostrar ingresos mensuales (MRR) hace falta definir los precios de cada plan.

**Verificación:** 99 tests (4 nuevos: pasos del alta, permisos, salud y totales de las métricas). Pantallas revisadas en computadora y celular.

## Etapa 12: menú lateral y navegación ágil (rama `mejora/etapa-12-menu-lateral`)

| Cambio | Archivo(s) |
|---|---|
| **Menú lateral** fijo a la izquierda, agrupado por cómo trabaja una distribuidora: Ventas, Logística, Depósito y Gestión. Se puede achicar a solo íconos (queda recordado). | `layouts/InternalLayout.jsx` |
| Arriba, siempre a mano: **Nuevo pedido (F2)** y **Buscar (Ctrl+K)**. Abajo: portal de comercios, usuario y salir. | ídem |
| **Buscador rápido (Ctrl+K / ⌘K):** ir a cualquier pantalla, hacer una acción, o encontrar un comercio, un pedido o un artículo y abrirlo directo, todo con el teclado. | `components/BuscadorRapido.jsx` |
| En el celular: barra superior con el nombre de la pantalla, buscar y "+ Pedido"; el menú se abre como cajón desde la izquierda. | `layouts/InternalLayout.jsx` |
| Las pantallas aceptan enlaces directos: `/app/pedidos?q=`, `/app/catalogo?q=`, `/app/cuentas-corrientes?cliente=` y `/app/preventa?cliente=` (preselecciona el comercio). | páginas |
| Los pedidos sin enviar se ven como número sobre "Tomar pedido". | ídem |

**Verificación:** lint y build OK. Prueba en navegador: buscador con teclado (buscar, moverse, abrir), F2, achicar el menú, cajón en celular, y sin desbordes a 1024 y 1280 px.
## Etapa 13: el bot de WhatsApp carga pedidos por la API (rama `mejora/etapa-13-bot-api`)

Antes, el bot escribía directo en la base: confirmaba pedidos a cuenta corriente sin debitar la cuenta (de ahí el saldo mal de Autoservicio La Esquina), usaba numeración `PED-`, no auditaba y tapaba el stock negativo. Ahora pide todo al sistema.

| Cambio | Archivo(s) |
|---|---|
| API para el bot en `/api/v1/bot/:distribuidoraId`: `GET /contexto` (quién escribe, por teléfono), `GET /productos` (catálogo con su lista), `POST /pedidos` (carga con las reglas del sistema) y `GET /pedidos` (últimos pedidos de ese teléfono). | `routes/bot.routes.js` |
| Autenticación servidor a servidor con `BOT_API_KEY` (32+ caracteres, comparación en tiempo constante) y verificación de que la distribuidora esté activa. | `middlewares/botAuth.middleware.js` |
| El teléfono se compara normalizado (acepta 0, 15 y +54 9). Si dos comercios tienen el mismo número, no se adivina. | `routes/bot.routes.js` |
| Comercio conocido: su lista, cuenta corriente, límite de crédito (queda a aprobar si lo supera), débito, stock y numeración P-000001. Número desconocido: precio minorista, contado y **siempre a aprobar**, sin tocar stock ni deuda. | `services/pedido.service.js` (`revisionObligatoria`) |
| Reintentos sin duplicados (referencia del borrador) y auditoría de cada pedido del bot. | `routes/bot.routes.js` |

**Para ponerlo en marcha:** cargar la misma `BOT_API_KEY` en este backend y en el motor de chatbots (más `MAYORISTA_API_URL` allá), y mergear el PR del repo `chatbot` después de desplegar este. Ver `.env.example`.

**Verificación:** 106 tests (7 nuevos, uno con el servicio de pedidos real). Prueba de punta a punta del adaptador real del bot contra esta API: identifica al comercio, lista mayorista, pedido P-000001, débito en cuenta corriente, stock y auditoría.

## Etapa 14: proveedores, compras e ingreso de mercadería (rama `mejora/etapa-14-compras`)

**Necesita la migración `004_proveedores_compras.sql`** (solo crea tablas nuevas). Mientras no se aplique, Compras y Proveedores muestran un aviso y el resto del sistema sigue igual.

| Cambio | Archivo(s) |
|---|---|
| **Proveedores:** ficha con datos, plazo de pago y demora de entrega, saldo inicial, lo que se les debe y botón de WhatsApp. | `services/proveedores.service.js`, `ProveedoresPage.jsx` |
| **Lista de precios del proveedor:** se sube el Excel o CSV tal como lo manda (reconoce columnas de código, descripción, precio, marca). Antes de guardar muestra nuevos, suben, bajan y la variación promedio. Se indica si los precios traen IVA 21%, 10,5% o son netos. | ídem |
| **Vincular** cada artículo propio con su renglón de la lista: sugerencias automáticas por código o por nombre parecido, "vincular todas las seguras", y unidades por bulto (factor). | ídem |
| **Actualizar costos y precios en un paso:** costo neto = precio de lista × factor ÷ (1 + IVA). Opcional: subir los precios de venta manteniendo el margen, con redondeo a $1/$10/$50/$100. Muestra antes y después, y se puede **deshacer** (no pisa lo que se cambió a mano después). | `services/precios.service.js` |
| **Compras:** orden de compra (se manda al proveedor por WhatsApp) o compra con la mercadería en la mano. Al recibir (total o parcial) suma stock con su movimiento, actualiza el costo de reposición y suma la deuda con el proveedor; de contado registra compra y pago. Vencimiento automático según el plazo del proveedor. Anular revierte stock y deuda, sin dejar stock negativo. Numeración C-000001. | `services/compras.service.js`, `ComprasPage.jsx` |
| **Cuenta corriente con proveedores:** compras, pagos (efectivo, transferencia, cheque), notas de crédito y saldo. | ídem |
| **Vencimientos:** en el Tablero, lo vencido y lo que vence esta semana. | `components/PrimerosPasos.jsx` |
| Desde **Inteligencia → Reposición**, "Armar orden de compra" precarga los artículos sugeridos. | `InteligenciaPage.jsx` |
| Avisos con botón (por ejemplo "Deshacer"); diálogo, buscador de artículos y fecha sin zona horaria compartidos. | `components/` |

**Permisos:** Depósito ve proveedores y carga y recibe compras; Administración además importa listas, actualiza costos, paga y anula.

**Verificación:** 118 tests (12 nuevos: migración faltante, permisos, importación con vista previa, costo neto con IVA y factor, margen y redondeo, deshacer sin pisar, compra a cuenta corriente y de contado, recepción parcial, anulación sin stock negativo, vencimientos). Recorrido en navegador en computadora y celular.

## Etapa 15: facturación electrónica ARCA (rama `mejora/etapa-15-arca`)

Traída de GestorCar (WSAA + WSFEv1 por delegación) y adaptada a una distribuidora. **Necesita la migración `005_facturacion_arca.sql`** (dos tablas nuevas y dos columnas con valor por defecto).

| Cambio | Archivo(s) |
|---|---|
| Conexión real con ARCA: firma con el certificado de MB Software, ticket de acceso compartido (~12 h), último autorizado y CAE. Mismo esquema que GestorCar: **sirve el mismo certificado** (la delegación es al CUIT, no al sistema). | `services/arca/arca.ws.js` |
| **Tipo automático:** emisor Responsable Inscripto → A si el comercio es RI con CUIT, si no B. Monotributo o Exento → C. Concepto "productos" (sin fechas de servicio). | `services/arca/facturacion.service.js` |
| **IVA por artículo** (21%, 10,5%, 27%…): se discrimina por alícuota desde precios finales, y neto + IVA da exacto el total del pedido (coincide con la cuenta corriente). | ídem |
| **Numeración sin saltos:** las emisiones de una distribuidora se hacen de a una; el número lo da ARCA. Nunca se guarda un comprobante sin CAE aprobado. | ídem |
| **Notas de crédito** asociadas a la factura (anulación total). | ídem |
| **PDF oficial** con letra y código, emisor y receptor, IVA por alícuota (A) o "IVA contenido" Ley 27.743 (B), CAE y **QR**. En pruebas sale marcado "sin validez fiscal". | `services/arca/facturaPdf.service.js` |
| **Libro IVA ventas** del mes en CSV para el contador (notas de crédito en negativo, columnas por alícuota). | ídem |
| Pantalla **Facturación:** pedidos para facturar (de a uno o varios), comprobantes del mes con PDF y nota de crédito, y **Configurar ARCA** con los pasos (punto de venta, delegación al CUIT de MB Software) y **Probar conexión**. "Facturar (ARCA)" también desde Pedidos. | `FacturacionPage.jsx` |
| Si al comercio le falta la condición frente al IVA, se pide en el momento y queda guardada. | ídem |
| **SuperAdmin:** botón ARCA por distribuidora para habilitar en pruebas o pasar a producción. La distribuidora no puede ponerse sola en producción. | `SuperAdminDashboard.jsx` |
| Se quitó el servicio viejo que respondía "no implementado". La tabla vieja `comprobantes_fiscales` no se toca. | — |

**Variables nuevas** (ver `.env.example`): `ARCA_HOMO_CERT_B64`, `ARCA_HOMO_KEY_B64`, `ARCA_PROD_CERT_B64`, `ARCA_PROD_KEY_B64`, `ARCA_CUIT_REPRESENTANTE`. Script para generar el pedido de certificado: `backend/scripts/generar-certificado-arca.sh`.

**Pendiente:** percepciones de IIBB en la factura (hoy `ImpTrib` va en 0) y notas de crédito parciales por devolución.

**Verificación:** 129 tests (11 nuevos con un ARCA simulado que responde como el real: CUIT, desglose por alícuota, tipo A/B/C, XML enviado, rechazo sin guardar, sin habilitar, doble factura, nota de crédito asociada, libro IVA, PDF y QR, permisos). **No se probó contra ARCA real** (hace falta el certificado).

## Etapa 16: cheques y conciliación bancaria (rama `mejora/etapa-16-cobros`)

**Necesita la migración `006_cheques_conciliacion.sql`** (dos tablas nuevas, no toca datos). Sin ella las cobranzas siguen igual que antes y las pantallas nuevas avisan.

| Cambio | Archivo(s) |
|---|---|
| **Cobro con cheques:** al elegir "Cheque" en Cuentas y cobros o en el reparto se cargan banco, número, fecha de pago, importe y si es eCheq (varios por cobro). El importe del cobro es la suma. No acepta el mismo cheque dos veces. | `CargaCheques.jsx`, `cuentaCorriente.service.js`, `reparto.service.js` |
| El **recibo PDF** lista los cheques recibidos. | `documentosPdf.service.js` |
| Pantalla **Cheques:** en cartera, para depositar hoy, por vencer (el banco los toma hasta 30 días después de la fecha de pago), calendario de las próximas 8 semanas. **Depositar** y **endosar a un proveedor** en lote (baja la deuda con el proveedor), **acreditados**, y **deshacer** el último paso. | `ChequesPage.jsx`, `cheques.service.js` |
| **Cheque rechazado:** se le vuelve a cargar al comercio el importe más los gastos del banco; si estaba endosado, también se le vuelve a deber al proveedor. | ídem |
| Cargar los cheques que ya estaban en la caja antes de usar el sistema (sin mover cuentas). | ídem |
| Pantalla **Banco:** se sube el extracto del home banking (Excel o CSV de cualquier banco; solo se leen los ingresos; subirlo dos veces no duplica). Para cada ingreso propone de quién es: por **CUIT**, por **nombre**, por **importe**, y por **lo que ya se concilió antes** (aprende). Si un preventista ya había cargado esa transferencia, solo se confirma (no se cobra dos veces). "Confirmar las seguras" de una vez. | `ConciliacionPage.jsx`, `conciliacion.service.js` |
| **Transferencias cargadas que no aparecen en el banco:** lista de cobros informados por el equipo que todavía no se vieron en ningún extracto. | ídem |
| Menú: nuevo grupo **Cobranzas** (Cuentas y cobros, Cheques, Banco, Facturación). | `InternalLayout.jsx` |

**Sin servicios externos:** no usa APIs de bancos ni de Mercado Pago; todo sale del archivo que baja el usuario.

**Verificación:** 145 tests (16 nuevos con la base simulada: cheques en la cobranza y en el reparto, suma, repetidos, sin migración, diferidos, endoso, rechazo con gastos y endosado, resumen de cartera, permisos, lectura de extractos con encabezados y formatos argentinos, duplicados, sugerencias, cobro y conciliación en una sola transacción). Pantallas revisadas en el navegador con datos de prueba (escritorio y celular). **No probado contra MySQL real.**

## Etapa 17: precios y promociones (rama `mejora/etapa-17-precios`)

**Necesita la migración `007_promociones.sql`** (una tabla nueva y tres columnas con valor por defecto; no toca datos). Sin ella los pedidos se calculan a precio de lista, como siempre.

| Cambio | Archivo(s) |
|---|---|
| **Promociones:** % de descuento desde cierta cantidad (varias del mismo artículo = **escalas**) y **lleva X paga Y** (12x11, 3x2). Para un artículo, una categoría, una marca o todo; por lista de precios; con fechas de inicio y fin; se pueden pausar o duplicar. | `PreciosPage.jsx`, `promociones.service.js` |
| **Bonificación por comercio:** un % general sobre su lista. | ídem |
| **No se acumulan:** a cada renglón se le aplica lo que más le conviene al cliente (la mejor promo o la bonificación). | `utils/promos.js` |
| El **pedido** guarda el precio de lista y la promo de cada renglón; el precio unitario es el final. Se ve en el remito. La factura ARCA y la cuenta corriente usan el total con promos. | `pedido.service.js`, `documentosPdf.service.js` |
| **Preventa:** etiqueta de promo en el catálogo, precio tachado y ahorro en el carrito, y el aviso **"+2 y tiene 10%"** (un toque suma lo que falta). Funciona sin conexión (las promos se guardan en el celular). | `PreventaPage.jsx` |
| **Portal:** el mismo cálculo y los mismos avisos en el carrito del comercio. | `PortalTiendaPage.jsx`, `catalogo.service.js` |
| **Bot:** la lista de productos muestra las promos y, al confirmar, el ahorro (PR del repo chatbot). | `bot.routes.js` |
| **Aumentos masivos:** % a una categoría, marca, proveedor o todo, con redondeo; primero la **vista previa** con precio viejo → nuevo, y después se aplica. Lista de **últimos cambios con Deshacer**. | `precios.service.js`, `PreciosPage.jsx` |
| Arreglo: el redondeo a $10 subía de más en algunos casos (100 × 1,1 daba 120). | `precios.service.js` |
| Arreglo: devolver todo un renglón con promo acredita exactamente lo cobrado. | `devolucion.service.js` |

**El mismo cálculo en servidor y pantalla:** `frontend/src/utils/promos.js` es copia de `backend/src/utils/promos.js`; un test compara los dos con 54 casos.

**Pendiente (próxima etapa, depósito):** lotes con vencimiento y envases retornables.

**Verificación:** 155 tests (10 nuevos). Pantallas revisadas en el navegador con datos de prueba. **No probado contra MySQL real.**

## Etapa 18: depósito (rama `mejora/etapa-18-deposito`)

**Necesita la migración `008_deposito.sql`** (cinco tablas nuevas; no toca datos). Sin ella el stock funciona como antes y la pantalla avisa.

| Cambio | Archivo(s) |
|---|---|
| **Vencimientos:** se cargan al recibir una compra (columna "Vence") o a mano para lo que ya está en el depósito. Lo que queda de cada lote se calcula con el stock actual, suponiendo que sale primero lo que vence primero: no hay que elegir lote al vender. | `deposito.service.js`, `ComprasPage.jsx` |
| Pantalla **Control de stock → Vencimientos:** vencidos con stock, lo que vence esta semana y en 30 días, con su valor al costo. "Dar de baja" lo vencido y **"Armar promo para liquidar"** (abre la promo con el artículo cargado). | `DepositoPage.jsx`, `PreciosPage.jsx` |
| **Bajas y ajustes con motivo** (vencido, roto, faltante, consumo interno, devuelto al proveedor, ingreso): cada uno queda con su valor y quién lo hizo. Total de **pérdidas del período**. El ajuste rápido de Artículos también queda registrado. | ídem, `catalogo.controller.js` |
| **Conteo de inventario:** se cuenta todo o una categoría (Enter pasa al siguiente), se ven diferencias y el faltante/sobrante en pesos al momento; al terminar se corrige el stock de lo contado. Opción **a ciegas** (quien cuenta no ve el stock del sistema). | ídem |
| **Envases retornables:** tipos de envase con su valor y a qué artículos van. Al entregar un pedido el comercio queda debiendo los envases (una sola vez por pedido). El repartidor registra los vacíos que devuelve desde el **Reparto del día** (ve cuántos debe). Lista de comercios con envases y el valor en la calle. | `deposito.service.js`, `pedido.service.js`, `HojaRutaPage.jsx` |

**Verificación:** 166 tests (11 nuevos: reparto de stock entre lotes, resumen de vencimientos, bajas con valor y movimiento, no bajar de más, conteo con faltante y sobrante, ajuste rápido con y sin migración, permisos, envases al entregar y una sola vez, devolución y permisos del repartidor, saldos, compra con vencimiento y sin migración). Pantallas revisadas en el navegador (escritorio y celular). **No probado contra MySQL real.**

## Etapa 19: caja, gastos, rentabilidad y código de barras (rama `mejora/etapa-19-caja`)

**Necesita la migración `009_caja_gastos.sql`** (tres tablas nuevas y dos columnas vacías; no toca datos).

| Cambio | Archivo(s) |
|---|---|
| **Caja del día:** se abre con el saldo inicial (sugiere lo contado en el último cierre). Mientras está abierta **suma sola** el efectivo: rendiciones del reparto, cobranzas en efectivo de la oficina, pagos en efectivo a proveedores y gastos en efectivo; más aportes, retiros y depósitos en el banco cargados a mano. Los cobros en la calle no se cuentan dos veces (entran con la rendición). | `finanzas.service.js`, `FinanzasPage.jsx` |
| **Cierre con arqueo:** se cuenta por billete (o se pone el total), se ve la diferencia en el momento y queda el historial de cierres con faltantes y sobrantes. | ídem |
| **Gastos:** categorías listas (combustible, sueldos, alquiler, servicios…), medio de pago, camión y comprobante; totales por categoría. Un gasto en efectivo de una caja ya cerrada no se puede borrar. | ídem |
| **Rentabilidad:** ventas, costo de lo vendido, margen bruto, gastos, mermas y **resultado** del período; por categoría, vendedor o canal (preventista, portal, bot), zona, comercio y artículo (los que más y menos ganancia dejan). Descuenta el IVA de las ventas si la distribuidora es Responsable Inscripta (se puede cambiar). | ídem |
| Cada pedido guarda el **costo de cada renglón** al venderse; para los pedidos anteriores se estima con el costo actual y la pantalla lo avisa. | `pedido.service.js` |
| **Código de barras:** en la ficha del artículo, en la búsqueda del catálogo y en la importación de Excel (columna EAN o código de barras). Con un lector: en **Tomar pedido** cada lectura suma una unidad al carrito, y en el **Conteo de inventario** cada lectura suma 1 a lo contado. No se puede repetir entre artículos. | `catalogo.service.js`, `PreventaPage.jsx`, `DepositoPage.jsx` |
| **Editar artículos:** el catálogo no tenía forma de editar un artículo desde la pantalla; ahora se toca el nombre y se abre la ficha (el stock se cambia aparte, con ajuste). | `CatalogoPage.jsx` |
| Menú: el grupo de cobranzas pasa a llamarse **Finanzas** y suma Caja y gastos y Rentabilidad. | `InternalLayout.jsx` |

**Verificación:** 174 tests (8 nuevos). Pantallas revisadas en el navegador (escritorio y celular). **No probado contra MySQL real.**

## Etapa 20: página pública renovada y conectada (rama `mejora/etapa-20-landing`)

Sin migraciones.

| Cambio | Archivo(s) |
|---|---|
| **Página del producto nueva**, con el mismo diseño del sistema: portada, el recorrido de un pedido en seis pasos (pedido, depósito, reparto, factura, cobro, números), los seis problemas que resuelve, pantallas reales con datos de ejemplo, qué incluye cada módulo, planes (Core, Full y módulo de IA, sin precios), preguntas frecuentes actualizadas y pedido de demo que arma el mensaje de WhatsApp. Solo describe funciones que el sistema ya tiene. | `LandingPage.jsx`, `public/landing/*.webp` |
| **Conectada:** la página ahora está en la raíz del sitio (también sigue en `/promo`). Quien ya inició sesión va directo a su panel. El login tiene "Conocer el sistema" y una dirección inexistente lleva a la portada en vez de al login. Título y vista previa al compartir el enlace (Open Graph). | `App.jsx`, `LoginPage.jsx`, `index.html` |
| **Portal: "Repetir este pedido".** El comercio que inició sesión ve sus últimos 5 pedidos y los vuelve a cargar en el carrito con un toque, con el stock y los precios de hoy (avisa lo que no tiene stock). | `public.routes.js`, `PortalTiendaPage.jsx` |

**Verificación:** 175 tests (1 nuevo). Página revisada en el navegador en escritorio y celular, sin desbordes; enlaces del login y direcciones inexistentes probados.

## Etapa 21: comisiones de vendedores (rama `mejora/etapa-21-comisiones`)

**Necesita la migración `010_comisiones.sql`** (dos tablas nuevas; no toca datos).

| Cambio | Archivo(s) |
|---|---|
| Pantalla **Comisiones** (Finanzas): por período (mes, quincenas, mes pasado), cada preventista con sus pedidos, lo que vendió, lo que cobró y su comisión. La comisión se configura ahí mismo: un % **sobre lo que vende**, **sobre lo que cobra** o **sobre la ganancia** (venta menos costo). | `comisiones.service.js`, `ComisionesPage.jsx` |
| **Liquidar:** queda fija (no cambia si después se modifica un pedido) y, si se quiere, se carga sola como gasto "Sueldos y cargas" (por transferencia o en efectivo, que sale de la caja). No deja liquidar dos veces el mismo período. Se puede anular (también borra el gasto, salvo que ya esté en una caja cerrada). | ídem |
| El **preventista** ve en Tomar pedido cómo viene su mes: cuánto vendió y cuánto lleva de comisión. No ve costos ni lo de otros vendedores. | `PreventaPage.jsx` |

**Verificación:** 179 tests (4 nuevos). Pantalla revisada en escritorio y celular. **No probado contra MySQL real.**

## Etapa 22: varios depósitos y traspasos (rama `mejora/etapa-22-depositos`, después de la 21)

**Necesita la migración `011_depositos.sql`** (cuatro tablas nuevas y dos columnas vacías; no toca datos). Mientras haya un solo depósito, todo funciona exactamente como antes y no aparece nada nuevo en las pantallas.

| Cambio | Archivo(s) |
|---|---|
| **Cómo funciona:** el stock total de cada artículo sigue siendo el de siempre. Cada depósito extra (sucursal, segundo galpón) guarda su cantidad, y el **principal tiene el resto**. Así todo lo que ya existía sigue igual. | `depositos.service.js` |
| **Control de stock → Depósitos y traspasos:** alta de depósitos, tabla con el stock de cada artículo en cada depósito y **traspasos** entre depósitos (con nota de remito o chofer; no deja pasar más de lo que hay). | `DepositoPage.jsx` |
| **Pedidos:** en Tomar pedido aparece "Sale de" (se recuerda en el celular); el catálogo muestra el stock de ese depósito y el pedido se valida y descuenta de ahí. Al cancelar o devolver, vuelve al mismo depósito. Aprobar un pedido retenido también valida el depósito. | `pedido.service.js`, `devolucion.service.js`, `PreventaPage.jsx` |
| **Compras:** "Entra a" elige el depósito; anular la compra lo descuenta del mismo. | `compras.service.js`, `ComprasPage.jsx` |
| **Bajas, ajustes y conteo de inventario** por depósito. | `deposito.service.js` |
| **Comanda de carga** filtrable por depósito. | `PedidosDepositoPage.jsx` |

**Verificación:** 185 tests (6 nuevos). Pantallas revisadas en escritorio y celular. **No probado contra MySQL real.**

## Etapa 23: orden de reparto (rama `mejora/etapa-23-ruta`, después de la 22)

**Necesita la migración `012_orden_reparto.sql`** (columnas vacías y una tabla; no toca datos). **Sin servicios pagos.**

| Cambio | Archivo(s) |
|---|---|
| **Ubicación de cada comercio:** el repartidor o preventista toca "Estoy acá: guardar ubicación" parado en la puerta (usa el GPS del celular; no hace falta escribir coordenadas ni pagar un servicio de mapas). El administrador guarda igual el **punto de salida** (el depósito). | `reparto.service.js`, `HojaRutaPage.jsx` |
| **Ordenar recorrido:** con un toque, el sistema ordena las paradas de cada camión por cercanía (vecino más cercano y mejora 2-opt, en línea recta). Los comercios sin ubicación quedan al final en su orden habitual. Muestra los km aproximados. | `utils/ruta.js` |
| **A mano:** flechas para subir o bajar una parada; ese orden queda como **recorrido habitual** de esos comercios y se usa solo los días siguientes. | ídem |
| **Abrir en Google Maps** con las paradas en orden (gratis, sin clave; hasta 10 paradas por enlace). | ídem |

**Límite honesto:** las distancias son en línea recta, no por calles. Para distancias reales por calle haría falta un servicio pago de mapas (no se agregó).

**Verificación:** 192 tests (7 nuevos: optimizador en línea recta y en cuadrado, enlace de Maps, orden automático con y sin ubicación y recorrido habitual, orden manual, ubicación válida, hoja de ruta ordenada con km). Pantalla revisada en celular y escritorio. **No probado contra MySQL real.**

## Etapa 24: revisión general (rama `mejora/etapa-24-revision`)

Se probó el sistema contra una base real (MariaDB 10.11 con `schema.sql` y las 12 migraciones), no solo con pruebas simuladas.

### Cómo se probó
| Prueba | Resultado |
|---|---|
| Recorrido de punta a punta por la API: catálogo, promos, pedidos, remito, reparto, envases, cobranza con cheques, depósito de cheques, conciliación, compras, depósitos y traspasos, ajustes, conteo, caja, rentabilidad, comisiones, factura (vista previa), tablero, portal, bot y permisos por rol. | 21/21 pasos bien, sin errores 500. Queda en `backend/scripts/recorrido-completo.mjs` para repetirlo. |
| Recorrido de pantallas con los 4 roles (admin, preventista, repartidor, depósito), en computadora (1366 px) y celular (390 px). | Sin errores de consola, sin respuestas fallidas, sin desbordes horizontales. |
| Migraciones corridas dos veces seguidas sobre la misma base. | Todas pasan. 002 y 003 ahora se pueden repetir sin error. |
| `npm audit` de producción (backend y frontend). | 0 vulnerabilidades. |
| Revisión de aislamiento entre distribuidoras (cada UPDATE/DELETE). | Sin hallazgos. |

### Arreglos
| Cambio | Archivo(s) |
|---|---|
| (PR aparte, urgente) Editar un artículo o un cliente ya no pisa stock, costo, unidad, lista, tope ni acceso web con valores por defecto. | `schemas/catalogo.schema.js`, `schemas/cliente.schema.js` |
| Un identificador inválido en la URL devuelve 400 en vez de error 500. | `middlewares/error.middleware.js` |
| "Total en calle a cobrar" suma solo saldos deudores; antes restaba los saldos a favor y no coincidía con el tablero. Los saldos a favor se muestran como "a favor $X". | `services/cuentaCorriente.service.js`, `CuentasCorrientesPage.jsx` |
| Las pantallas se cargan a medida que se usan: el archivo inicial bajó de 808 KB a 406 KB (120 KB comprimido). Preventa, hoja de ruta, portal y login siguen cargando al instante. | `App.jsx`, `components/DevolucionEnvases.jsx` |
| Los textos de auditoría de caja, gastos y comisiones muestran importes y fechas legibles ("faltante $100", "del 01/12/2026 al 31/12/2026"). | `routes/finanzas.routes.js`, `routes/comisiones.routes.js` |
| Migraciones 002 y 003 se pueden correr de nuevo sin error. | `db/migrations/002_*.sql`, `003_*.sql` |

## Etapa 25: códigos de barras en los artículos (rama `mejora/etapa-25-codigos-barras`)

Requiere la migración **013** (`013_codigos_barras.sql`, no destructiva, se puede correr más de una vez) para los códigos de caja. Sin ella, todo lo demás funciona y la pantalla avisa qué migración falta.

| Cambio | Archivo(s) |
|---|---|
| Cada artículo puede tener, además de su código principal, hasta 10 códigos de caja, bulto o display. Cada uno dice cuántas unidades suma al escanearlo (la caja de 12 suma 12). Ningún código puede repetirse entre artículos. | `db/migrations/013_codigos_barras.sql`, `services/codigos.service.js`, `CatalogoPage.jsx` |
| Al tomar pedido, contar inventario y cargar compras, escanear el código de la caja suma sus unidades. Con `3*código` se suman tres lecturas de una vez. | `PreventaPage.jsx`, `DepositoPage.jsx`, `ComprasPage.jsx`, `components/BuscarArticulo.jsx`, `utils/barras.js` |
| Escaneo con la cámara del celular, sin instalar nada (Chrome en Android). En iPhone el botón no aparece: se sigue usando el lector o el teclado. | `components/EscanerCamara.jsx` |
| El código se reconoce igual con o sin el 0 inicial (UPC-A de 12 dígitos o EAN-13). | `utils/barras.js` (backend y frontend) |
| Etiquetas con código de barras en hoja A4 (24 o 10 por hoja), con o sin precio, por página, categoría o todo el catálogo. Si el artículo no tiene código se imprime el SKU, que el lector también encuentra. Verificadas con un lector de códigos real (EAN-13 y Code 128). | `services/etiquetasPdf.service.js`, `utils/barras.js` |
| Código interno para artículos sin código de fábrica: EAN-13 con prefijo 20 (reservado para uso interno), de a uno desde la ficha o para todos los que falten. | `services/catalogo.service.js`, `routes/internal.routes.js` |
| La planilla de importación acepta el código de la caja y sus unidades (`Codigo_Caja`, `Unidades_Caja`, también `DUN`, `unidades_por_bulto`, etc.). | `schemas/catalogo.schema.js`, `services/catalogo.service.js`, `controllers/catalogo.controller.js` |
| Arreglo: al dar de alta un artículo con un código ya usado, el artículo quedaba creado sin código aunque la pantalla mostraba error. Ahora se valida antes de crear. | `services/catalogo.service.js` |
| Arreglo: los avisos de "falta migración" que venían de algunos servicios no llegaban a la pantalla como aviso. | `middlewares/error.middleware.js` |

## Etapa 26: avisos del día (rama `mejora/etapa-26-avisos`)

Migración opcional **014** (`014_proveedor_dias_visita.sql`, no destructiva, se puede repetir): días en que pasa cada proveedor. Sin ella, todo lo demás funciona.

| Cambio | Archivo(s) |
|---|---|
| "Avisos del día" en la barra (y campanita en el celular): junta lo pendiente con un número, y cada aviso lleva a la pantalla donde se resuelve. Se actualiza solo cada 3 minutos y al volver a la pestaña. | `services/avisos.service.js`, `components/Avisos.jsx`, `hooks/useAvisos.js`, `layouts/InternalLayout.jsx` |
| Qué avisa: pedidos esperando aprobación, pedidos para preparar, entregas en la calle (repartidor), artículos sin stock o bajo el mínimo, lotes vencidos o por vencer, cheques para depositar (urgente cuando se acercan los 30 días desde la fecha de pago), facturas de proveedor vencidas o por vencer, proveedores que pasan hoy, comercios pasados de su tope, caja de un día anterior sin cerrar e ingresos del banco sin asignar. | `services/avisos.service.js` |
| Cada rol ve lo suyo: administración todo; depósito stock, vencimientos, pedidos y proveedores; preventista los comercios pasados de tope; repartidor sus entregas. Si un módulo no tiene su migración, su aviso no aparece. | `services/avisos.service.js` |
| El tablero muestra arriba "Lo que hay para atender". | `DashboardPage.jsx` |
| Proveedores: elegir qué días pasa; en la lista se ve "Hoy pasa". | `services/proveedores.service.js`, `ProveedoresPage.jsx` |
| Catálogo abre filtrado desde el aviso (`?stock=sin` / `?stock=bajo`). | `CatalogoPage.jsx` |

## Etapa 27: cobranza por WhatsApp (rama `mejora/etapa-27-cobranza`, sobre la 26)

Migración opcional **015** (`015_cobranza.sql`, no destructiva, se puede repetir): guarda el mensaje propio y el historial de recordatorios. Sin ella se usa el mensaje de fábrica y no queda registro de a quién se le avisó.

| Cambio | Archivo(s) |
|---|---|
| Nueva pestaña "Deuda por antigüedad" en Cuentas y cobros: cuánto debe cada comercio hasta 30 días, 31 a 60, 61 a 90 y más de 90, con totales y porcentaje. Los pagos cancelan primero lo más viejo; un saldo sin cargos que lo expliquen (saldo inicial) cuenta como de más de 90 días. Primero aparece el que debe hace más tiempo. | `services/cobranza.service.js`, `components/Cobranza.jsx`, `CuentasCorrientesPage.jsx` |
| Botón "Recordar": abre WhatsApp con el mensaje armado (saldo, cuánto tiene más de 30 días, enlace al estado de cuenta en PDF y alias/CBU para transferir). Queda registrado y se ve "Último aviso: hace N días". Filtros: con deuda de más de 30 días, sin aviso en la última semana. | `services/cobranza.service.js`, `utils/documentos.js` |
| El administrador edita el texto del mensaje con vista previa. Si un dato no está cargado (por ejemplo el CBU), la línea que lo usa no se manda. | `components/Cobranza.jsx` |
| Nuevo aviso del día: comercios que deben hace más de 60 días y no recibieron recordatorio esta semana. | `services/avisos.service.js` |

## Etapa 28: presupuestos (rama `mejora/etapa-28-presupuestos`, sobre la 27)

Requiere la migración **016** (`016_presupuestos.sql`, no destructiva, se puede repetir). Sin ella, la pantalla avisa qué falta.

| Cambio | Archivo(s) |
|---|---|
| Nueva sección "Presupuestos" (administración y preventistas): para un comercio cargado o para otro cliente (nombre y teléfono), con referencia, lista, días de validez, descuento por artículo (hasta 50%) y observaciones. Los precios los calcula el servidor con la lista, las promociones del día y la bonificación del comercio; el preventista cotiza con la lista del comercio. | `services/presupuestos.service.js`, `PresupuestosPage.jsx` |
| Estados: abierto, por vencer (2 días), vencido, aceptado, no aceptado, anulado. Resumen con lo abierto en juego. | `services/presupuestos.service.js` |
| PDF y envío por WhatsApp con enlace (válido 30 días). | `services/documentosPdf.service.js`, `routes/documentos.routes.js`, `utils/enlaceDocumento.js` |
| "Pasar a pedido": mientras está vigente respeta los precios cotizados (el renglón dice "Precio del presupuesto PR-…"); vencido, por defecto usa los de hoy (se puede elegir). Valida stock y crédito como cualquier pedido. No se puede pasar dos veces. | `services/presupuestos.service.js`, `services/pedido.service.js` |
| En Tomar pedido: "El cliente lo quiere pensar: guardar como presupuesto". | `PreventaPage.jsx` |
| Aviso del día: presupuestos que vencen en 2 días o vencieron sin respuesta. | `services/avisos.service.js` |

## Etapa 29: permisos finos por usuario (rama `mejora/etapa-29-permisos`, sobre la 28)

Migración opcional **017** (`017_permisos_usuario.sql`, no destructiva, se puede repetir) para guardar excepciones por usuario. Sin ella, cada usuario tiene los permisos de fábrica de su rol.

| Cambio | Archivo(s) |
|---|---|
| En Equipo, botón "Permisos" por usuario: ver costos, elegir la lista al vender, descuento máximo en presupuestos, ver presupuestos de otros, aprobar pedidos retenidos por crédito y anular pedidos. Se guarda solo lo distinto a lo que trae el rol; "Volver a los de su rol" lo deja como de fábrica. Administración tiene siempre todo. Queda en auditoría. | `services/permisos.service.js`, `UsuariosPage.jsx`, `routes/internal.routes.js` |
| Los permisos se controlan en el servidor, no solo en pantalla: el costo no sale del servidor para quien no lo puede ver (catálogo y escáner); aprobar y anular pedidos; lista de precios; tope de descuento; presupuestos propios. | `controllers/catalogo.controller.js`, `controllers/pedido.controller.js`, `services/pedido.service.js`, `services/presupuestos.service.js` |
| De fábrica se mantiene lo que ya había (depósito anula pedidos, solo Administración aprueba y elige lista). Cambios: preventistas y repartidores ya no reciben el costo de los artículos, el preventista descuenta hasta 10% en presupuestos y ve solo los suyos. | `services/permisos.service.js` |
| Las pantallas se adaptan: botón Aprobar y Anular en Pedidos, selector de lista en Tomar pedido y tope en el descuento del presupuesto. | `hooks/usePermisos.js`, `PedidosDepositoPage.jsx`, `PreventaPage.jsx`, `PresupuestosPage.jsx` |

## Etapa 30: gastos fijos y punto de equilibrio (rama `mejora/etapa-30-gastos-fijos`, sobre la 29)

Migración **018** (`018_gastos_fijos.sql`, no destructiva, se puede repetir) para los gastos fijos. El punto de equilibrio funciona igual sin ella, tomando lo gastado en los últimos 30 días.

| Cambio | Archivo(s) |
|---|---|
| Nueva pestaña "Gastos fijos y equilibrio" en Caja y gastos: alquiler, servicios, impuestos, contador, seguros… con importe, cada cuánto vence (mensual a anual), próximo vencimiento, medio de pago y cuántos días antes avisar. Si el mes es más corto, vence el último día. | `services/gastosFijos.service.js`, `FinanzasPage.jsx`, `routes/finanzas.routes.js` |
| "Pagar": carga el gasto en Gastos (si es en efectivo, sale de la caja como cualquier gasto) y el vencimiento pasa al siguiente. "No corresponde": pasa al siguiente sin cargar gasto. Un mismo vencimiento no se paga dos veces. Todo queda en auditoría. | `services/gastosFijos.service.js` |
| Punto de equilibrio: gastos fijos del mes ÷ margen bruto de los últimos 30 días = cuánto vender en el mes y por día (lunes a sábado), cuánto llevás vendido contra lo que tendrías que llevar a hoy y el resultado del mes (margen − gastos − mermas). | `services/gastosFijos.service.js`, `FinanzasPage.jsx` |
| Aviso del día: gastos fijos vencidos o por vencer. | `services/avisos.service.js` |

## Etapa 31: costos en dólares (rama `mejora/etapa-31-dolar`, sobre la 30)

Migración **019** (`019_costos_dolar.sql`, no destructiva, se puede repetir). Necesita la 004 (historial de precios para deshacer).

| Cambio | Archivo(s) |
|---|---|
| Cada artículo puede tener su costo en dólares (ficha del artículo o columna `Costo_USD` de la planilla). Con cotización cargada, el costo en pesos se calcula solo. | `services/catalogo.service.js`, `schemas/catalogo.schema.js`, `CatalogoPage.jsx` |
| Nueva pestaña "Dólar" en Precios y promos: se carga la cotización (a mano: oficial, mayorista o la del proveedor; no se consulta ningún servicio externo), se ve cómo quedan el costo y los precios de cada artículo en dólares, y se aplica. Opcional: mover los precios manteniendo el margen, con redondeo. Se puede deshacer desde los últimos cambios de precios. Historial de cotizaciones. | `services/dolar.service.js`, `routes/compras.routes.js`, `PreciosPage.jsx` |
| Quien no puede ver costos tampoco recibe el costo en dólares. | `controllers/catalogo.controller.js` |

## Etapa 32: papelera (rama `mejora/etapa-32-papelera`, sobre la 31)

Migración **020** (`020_papelera.sql`, no destructiva, se puede repetir). Sin ella, eliminar avisa qué falta y gastos y promociones se siguen borrando como antes.

| Cambio | Archivo(s) |
|---|---|
| Ahora se pueden eliminar artículos (desde su ficha), comercios (desde el tope de crédito en Cuentas y cobros) y proveedores (desde su ficha). Quedan en la papelera y se pueden restaurar; al eliminar, el aviso trae "Deshacer". Solo Administración. | `services/papelera.service.js`, `routes/internal.routes.js`, `utils/papelera.js`, `CatalogoPage.jsx`, `CuentasCorrientesPage.jsx`, `ProveedoresPage.jsx` |
| No se elimina lo que está en uso: artículo con stock o en pedidos sin entregar, comercio con saldo o pedidos sin entregar, proveedor con deuda u órdenes sin recibir. El mensaje dice qué hacer (por ejemplo, desactivarlo). | `services/papelera.service.js` |
| Gastos y promociones borrados también van a la papelera y se pueden restaurar (la promoción vuelve pausada para revisarla; un gasto en efectivo de una caja ya cerrada no se restaura para no cambiar un arqueo). | `services/finanzas.service.js`, `services/promociones.service.js`, `services/papelera.service.js` |
| Nueva pantalla "Papelera" (Gestión), con filtro por tipo. | `PapeleraPage.jsx` |
| Al dar de alta un artículo con un SKU que ya existe, el mensaje dice de qué artículo es y si está en la papelera. | `services/catalogo.service.js` |

## Etapa 33: mi suscripción y cobro del sistema (rama `mejora/etapa-33-suscripcion`, sobre la 32)

Migración **021** (`021_suscripciones.sql`, no destructiva, se puede repetir). **Nada cambia para ninguna distribuidora hasta que el SuperAdmin le carga un vencimiento**: sin vencimiento no hay control.

| Cambio | Archivo(s) |
|---|---|
| Consola SuperAdmin → "Suscripciones": precios de cada plan y módulo y datos para transferir; por distribuidora: vencimiento, período de prueba, precio especial (congelado), descuento y notas. Registrar pago (corre el vencimiento los meses pagados desde el vencimiento actual), acreditar o rechazar los pagos informados, recordatorio armado por WhatsApp. Filtros: al día, vencen esta semana, con deuda, solo lectura, sin control. | `services/suscripciones.service.js`, `routes/superadmin.routes.js`, `pages/superadmin/Suscripciones.jsx` |
| "Mi suscripción" (solo Administración): estado, cuánto paga por mes y por qué (plan + módulos − descuento), alias/CBU con botón copiar, "Ya transferí: informar el pago", WhatsApp, planes y módulos con precio, e historial de pagos. | `pages/internal/SuscripcionPage.jsx`, `routes/internal.routes.js` |
| Reglas: aviso 5 días antes (solo Administración lo ve, arriba de cada pantalla y en avisos del día); vencida, 5 días de gracia con el aviso en rojo; desde el día 6, solo lectura: no se cargan pedidos (internos, portal y bot), presupuestos ni compras; se puede entrar, consultar y cobrar. El resto del equipo no ve montos: solo un aviso neutro si quedó en solo lectura. El SuperAdmin nunca queda bloqueado. | `middlewares/suscripcion.middleware.js`, `components/AvisoSuscripcion.jsx`, `services/avisos.service.js` |
| Pago con Mercado Pago: **no incluido**. Hace falta la cuenta y las credenciales de MB Software; queda preparado el medio "Mercado Pago" para registrarlo a mano. | — |

## Etapa 34: dólar automático (rama `mejora/etapa-34-dolar-automatico`, sobre la 33)

Migración opcional **022** (`022_dolar_automatico.sql`, no destructiva, se puede repetir). Variable opcional `DOLAR_API_URL` (vacía = dolarapi.com; `off` = no consultar nunca).

| Cambio | Archivo(s) |
|---|---|
| "Traer cotización de hoy" en Precios y promos → Dólar: muestra oficial, mayorista, blue y MEP (venta) de dolarapi.com, un servicio gratuito y sin clave; se toca una y se usa. Si el servicio no responde, se carga a mano como antes. | `services/dolar.service.js`, `PreciosPage.jsx` |
| "Seguir el dólar solo": de lunes a viernes después de las 12, el servidor trae la cotización elegida y, si se movió más que el umbral (por defecto 1%), actualiza costos (y precios con el mismo margen, si se elige). Queda en auditoría, en los avisos del día y se puede deshacer. Dos servidores no la aplican dos veces el mismo día. | `services/dolar.service.js`, `server.js`, `services/avisos.service.js` |

## Etapa 35: datos de demostración (rama `mejora/demo-distribuidora`)

Migración opcional **023** (`023_demo.sql`, no destructiva, se puede repetir). Sin ella, el botón avisa que falta.

| Cambio | Archivo(s) |
|---|---|
| Consola SuperAdmin → botón "Demo" en cada distribuidora: llena una cuenta **vacía** con datos inventados para mostrarla: 38 artículos con foto (dibujos propios, marcas ficticias) y código de barras, 8 categorías, 7 proveedores con días de visita, 24 comercios de Córdoba con ubicación y zona, compras con lotes y vencimientos, unos 45 días de pedidos (calle, portal y WhatsApp), entregas, cobranzas en efectivo, transferencia y cheque, depósitos, pagos a proveedores, gastos y gastos fijos, cotizaciones del dólar, promociones, comisiones, envases, presupuestos, la caja abierta y el reparto de hoy. Corre en segundo plano (segundos a pocos minutos) y muestra el avance. | `services/demo.service.js`, `demo/catalogo.json`, `routes/superadmin.routes.js`, `pages/superadmin/SuperAdminDashboard.jsx`, `frontend/public/demo/` |
| No se carga si la cuenta ya tiene artículos, comercios o pedidos, ni dos veces. Los usuarios inventados (preventistas, depósito) quedan inactivos y sin forma de entrar. Los dos primeros comercios tienen el portal con PIN 1234. | `services/demo.service.js` |
| "Borrar todos los datos": solo en cuentas cargadas con la demo, escribiendo el nombre exacto. Deja la cuenta vacía para arrancar en serio; los usuarios del cliente y su configuración quedan. | `services/demo.service.js` |
| Foto chiquita del artículo (si tiene) en Catálogo, Tomar pedido y el buscador. | `components/Miniatura.jsx`, `CatalogoPage.jsx`, `PreventaPage.jsx`, `BuscarArticulo.jsx` |

## Etapa 36: facturación que se activa sola y auditoría (rama `mejora/etapa-36-autogestion`)

Sin migración. Usa las variables `ARCA_PROD_*` y `ARCA_CUIT_REPRESENTANTE` que ya existían.

| Cambio | Archivo(s) |
|---|---|
| Facturación → Configurar ARCA → "Probar y activar": la distribuidora prueba la conexión real con ARCA (consulta, no emite) y, si anda, queda facturando sin esperar a MB Software. Si falla, dice qué paso revisar. El SuperAdmin sigue pudiendo cambiarlo a mano. | `services/arca/facturacion.service.js`, `routes/facturacion.routes.js`, `FacturacionPage.jsx` |
| Nadie puede cargar el CUIT de otra distribuidora ni el de MB Software, y cambiar el CUIT vuelve la facturación a pruebas hasta activarla de nuevo. | `services/arca/facturacion.service.js` |
| Pantalla "Auditoría" (Gestión, solo Administración) con búsqueda y fechas; en la consola SuperAdmin, la de todas las distribuidoras. | `services/auditoria.service.js`, `AuditoriaPage.jsx` |
| Los cambios de ambiente de ARCA hechos desde la consola quedan en la auditoría. | `routes/superadmin.routes.js` |

## Etapa 37: asistente (misma rama que la 36)

Sin migración. Usa `GEMINI_API_KEY`, que ya existía. Va con el módulo de IA y comparte su límite de consultas por hora.

| Cambio | Archivo(s) |
|---|---|
| Botón "Preguntale al asistente" en todas las pantallas (solo Administración): responde sobre ventas, ganancia, deudas, pedidos, stock, reposición y proveedores, y explica cómo usar el sistema. Solo consulta. | `services/asistente.service.js`, `AsistenteChat.jsx` |
| Lo que sabe del menú está en un archivo aparte: actualizarlo cuando cambie el menú. | `services/asistente-manual.js` |

## Etapa 38: cobrar con el Mercado Pago de la distribuidora (misma rama que la 36)

Migración **024** (`024_mercadopago.sql`, no destructiva, se puede repetir). Variables `MP_CLIENT_ID` y `MP_CLIENT_SECRET`; en la aplicación de Mercado Pago, "Redirect URLs": `<backend>/api/v1/public/mercadopago/conexion`. Sin las variables la opción no se muestra.

| Cambio | Archivo(s) |
|---|---|
| Configuración → Mercado Pago: la distribuidora conecta su cuenta y la plata le entra directo. Los accesos se guardan cifrados. | `services/mercadopago.service.js`, `MercadoPago.jsx` |
| Cuentas y cobros → elegir un comercio → link de pago por el saldo o una parte, para mandar por WhatsApp (vale 7 días). | `routes/mercadopago.routes.js`, `CuentasCorrientesPage.jsx` |
| Cuando el comercio paga, el cobro se anota solo, una única vez, por aviso de Mercado Pago o al abrir la cuenta. | `services/mercadopago.service.js` |
| No incluido: devoluciones y comisiones de Mercado Pago (se cargan a mano). Si la distribuidora se desconecta, los links ya enviados se pueden pagar pero no se anotan solos. | — |

## Etapa 39: situación del comercio en el BCRA (rama `mejora/etapa-39-bcra`)

Sin migración. Variable opcional `BCRA_API_URL` (vacía = api.bcra.gob.ar; `off` = apagada). **Uso comercial:** el BCRA (API BCRA-Consultas Técnicas) confirmó por mail en diciembre de 2026 que los datos de sus APIs se pueden usar comercialmente citando la fuente y cumpliendo la normativa general, incluida la de datos personales. No quitar la cita al pie del resultado.

| Cambio | Archivo(s) |
|---|---|
| Cuentas y cobros → lápiz del comercio (tope de crédito) → consultar por CUIT sus deudas y cheques rechazados. Solo Administración. El resultado no se guarda; la consulta queda en la auditoría. | `services/bcra.service.js`, `ConsultaBcra.jsx` |
| Si el comercio no tenía CUIT (o estaba mal), el que se escribe queda guardado: sirve también para facturarle. | `services/bcra.service.js` |
| Si el BCRA no responde se avisa: nunca se muestra como "sin deudas". | `services/bcra.service.js` |

## Etapa 40: comercios, guías y respaldo (rama `mejora/etapa-40-comercios`)

Sin migraciones ni variables nuevas.

- **Ventas → Comercios** (Administración): lista, alta y edición de todos los datos, tope, lista de precios y acceso al portal con PIN. Preventa usa el mismo formulario (`FormularioComercio.jsx`).
- **Cargar desde Excel**: `POST /internal/clientes/importar` y plantilla en `GET /internal/clientes/plantilla-excel`. Solo agrega: si ya hay un comercio con el mismo código, o con el mismo nombre y dirección, lo saltea. Con una fila mal no guarda nada. Un CUIT inválido queda vacío y se avisa en qué fila.
- **Paso a paso** en cada pantalla (`utils/guias.js`): botón en el menú y, en el celular, ícono arriba. Al cambiar una pantalla hay que actualizar su guía.
- **Respaldo**: `node scripts/backup-db.js` desde `backend` (ver `backend/scripts/RESPALDO.md`). La carpeta `backups/` queda fuera de Git.
- `.gitignore`: `*.log*.pem` estaba en una sola línea y no excluía ni los `.log` ni los `.pem`; se separaron.

## Etapa 41: tablero con desplegables (rama `mejora/etapa-41-tablero`)

Sin migraciones ni variables nuevas.

- **Tablero**: cada sección se abre y se cierra tocando su título (`Desplegable` en `components/ui.jsx`). Queda como la dejó el usuario en ese navegador. "Actividad reciente auditada" arranca cerrada.
- **BCRA**: el pie del resultado aclara que los datos se actualizan por mes y pueden tener demora.

## Etapa 42: indicador de carga (rama `mejora/etapa-42-spinner`)

Sin migraciones ni variables nuevas.

- Las pantallas y el asistente muestran un ícono girando mientras cargan (`Cargando` en `components/ui.jsx`). Usar esa pieza en pantallas nuevas.

## Etapa 43: listo para vender (rama `mejora/etapa-43-listo-para-vender`)

Sin migraciones. Variables nuevas, opcionales: `RESEND_API_KEY` y `CORREO_DESDE` (correo saliente) y `ALERTAS_EMAIL`. Sin ellas, "Olvidé mi contraseña" indica pedirla a Administración y no se mandan alertas.

- **Olvidé mi contraseña** (`/olvide`, `/restablecer`): enlace por correo, vale 30 minutos y una sola vez. No revela si el correo existe. Las sesiones ya abiertas siguen hasta que vencen.
- **Alertas**: los errores internos del servidor se avisan por correo, una vez por hora cada uno y hasta 10 por hora (`services/alertas.service.js`). No detecta que el servidor esté caído.
- **Nota de crédito parcial**: en Facturación → Comprobantes se elige cuánto se devuelve de cada artículo. La factura sigue vigente hasta que se acredita todo. No toca stock ni cuenta corriente: eso lo hace la devolución del pedido.
- **Términos y privacidad** (`/terminos`, `/privacidad`): borrador basado en lo que hace el sistema; falta la revisión de un abogado. Al sumar un servicio externo hay que actualizar la lista en `LegalPage.jsx`.
- **Respaldo**: el script toma una sola foto consistente de la base. Cómo programarlo en Mac: `backend/scripts/RESPALDO.md`.
- **No incluido**: percepciones de IIBB. Dependen de la provincia, la alícuota y si la distribuidora es agente de percepción, y cambian el total del pedido.

## Facturas duplicadas si se corta ARCA (rama `fix/factura-duplicada-arca`)

**Aplicar antes la migración `025_arca_intentos.sql`** (crea una tabla). Sin ella, emitir avisa que falta y no llama a ARCA.

- Antes de pedir el CAE se guarda el intento. Si la respuesta no llega, la próxima emisión le pregunta a ARCA por ese número: si estaba autorizado lo guarda, y si no, emite normalmente. Vale para facturas y notas de crédito.
- Probado contra MySQL real con ARCA simulado. Falta verlo con ARCA real.
