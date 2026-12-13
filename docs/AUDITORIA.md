# Auditoría y plan de transformación — GestorMayorista

Fecha: 10/12/2026 · Alcance: repositorio completo (`backend/`, `frontend/`, historial git de 51 commits).

## 1. Qué producto tenemos

SaaS multiempresa para **distribuidoras mayoristas argentinas** (consumo masivo: bebidas, almacén, limpieza).

| Área | Qué hace hoy |
|---|---|
| SuperAdmin | Alta de distribuidoras con admin inicial, planes CORE/FULL, add-on IA, suspensión, modo soporte (impersonación por header). |
| Preventa | Toma de pedidos por comercio y lista de precios, alta rápida de comercios, carga de pedido desde texto de WhatsApp con IA (Gemini). |
| Depósito | Listado de pedidos por estado, aprobación de pedidos retenidos por crédito, comanda consolidada de carga, remito PDF (A4 / ticket 80 mm), devoluciones parciales, asignación de camión. |
| Reparto | Hoja de ruta por zona/camión, marcar entregado, cobro en calle, rendición de caja del camión. |
| Catálogo | ABM de productos, 3 listas de precios, ajuste de stock, importación Excel con mapeo flexible de columnas, actualización de precios desde lista de proveedor con IA. |
| Cuentas corrientes | Saldos, límite de crédito, movimientos, cobranzas. |
| Facturación | "Lote ARCA" (ver hallazgo crítico C5). |
| Portal B2B (plan FULL) | Tienda pública por slug con colores de la distribuidora; pedido como invitado o como comercio con PIN. |
| Landing | Página comercial en `/promo`. |

**Stack:** Node 22 + Express 5 + mysql2 (MySQL en Aiven) + Zod + JWT · React 19 + Vite 8 + Tailwind 4 + React Router 7 · Gemini (`@google/genai`) · pdfkit · xlsx. Deploy: Vercel (frontend), backend sin configuración versionada.

**Tamaño:** ~10.800 líneas propias (≈4.300 backend, ≈6.500 frontend). Sin tests. Sin esquema de base de datos versionado.

## 2. Diagnóstico general

La idea de producto es buena y el nicho está bien elegido: preventa + depósito + reparto + cuenta corriente + portal B2B es exactamente el circuito de una distribuidora argentina, y la capa de tenant/roles está bien pensada en su forma general (todas las consultas filtran por `distribuidora_id`, transacciones con `FOR UPDATE` en stock y saldos).

El problema es la **ejecución**: el historial muestra código generado y corregido reactivamente cuando algo fallaba en producción ("fix(db): align … with current_balance"). Resultado: **varios flujos centrales no funcionan**, hay **una escalada de privilegios crítica**, la **facturación ARCA es simulada** y no hay forma de saber qué esquema de base espera el código.

## 3. Hallazgos críticos (bloquean venta del producto)

| # | Hallazgo | Evidencia | Impacto |
|---|---|---|---|
| C1 | **Un comercio del portal B2B puede operar el panel interno.** El token del comercio se firma con el mismo `JWT_SECRET` y `authenticate` no valida su tipo. `requireInternalTenant` lo acepta porque trae `distribuidoraId`. | `auth.service.js` (token `COMERCIO_B2B`), `auth.middleware.js`, rutas internas sin `requireRole` | Un cliente puede listar todos los comercios y pedidos, ver costos, y **registrar una cobranza a su favor** (`POST /internal/cuentas-corrientes/cobranzas`) para borrar su deuda. |
| C2 | **La toma de pedidos de preventa siempre falla.** El frontend envía `cliente_id` y `lista_precio`; el esquema exige `cliente_comercio_id` y `lista_aplicada`. | `PreventaPage.jsx` vs `pedido.schema.js` | El módulo central del producto devuelve 400 en cada pedido. |
| C3 | **El login de comercios del portal no existe.** El frontend llama `/comercio-login`; la ruta es `/login-comercio`. Además lee `lista_precio_default` donde el backend devuelve `comercio.listaPrecioDefault`. | `PortalTiendaPage.jsx`, `public.routes.js` | El plan FULL no puede operar con clientes mayoristas. |
| C4 | **Devoluciones y cobros en calle escriben columnas que el resto del sistema no usa** (`saldo_resultante`, `concepto`, `registrado_por`, tipos `NOTA_CREDITO`/`PAGO_RECIBIDO`) mientras pedidos y cobranzas usan `saldo_anterior`, `saldo_posterior`, `observaciones`, `registrado_por_user_id`. | `devolucion.service.js`, `reparto.service.js` vs `cuentaCorriente.service.js` | Con el esquema que usa el resto del código, estas operaciones fallan y hacen rollback; si no fallaran, los movimientos no se verían en el extracto. |
| C5 | **Facturación ARCA simulada presentada como real.** Se inventa un CAE (`76` + timestamp) y se guarda el comprobante como `AUTORIZADO`, sin llamar a WSAA/WSFEv1. | `arcaFacturacion.service.js` | Riesgo fiscal y legal para el cliente: comprobantes que parecen válidos y no lo son. La landing lo vende como funcionalidad. |
| C6 | **Manipulación de precios.** El comercio logueado elige `lista_aplicada` en el body (puede pedir ESPECIAL); un preventista puede cargar cualquier lista sin control. | `pedido.controller.js` `crearPublico`, `crearInterno` | Ventas por debajo del precio acordado. |
| C7 | **El catálogo público expone las tres listas de precios y el stock exacto** a cualquier visitante anónimo. | `catalogo.service.js` `listarCatalogoPublico` | La competencia ve los precios mayoristas y especiales. |
| C8 | **Importar un Excel sin columna de stock pone en 0 el stock de los productos existentes.** | `importarDesdeExcel` (`ON DUPLICATE KEY UPDATE stock_actual = VALUES(...)`, default 0) | Pérdida silenciosa del inventario al actualizar precios. |

## 4. Problemas importantes

**Seguridad**
- Sin rate limiting en `/auth/login` ni en el login por PIN (PIN de 4 dígitos → fuerza bruta trivial).
- Sin cabeceras de seguridad (helmet). CORS acepta cualquier `*.vercel.app` (cualquier proyecto de Vercel de terceros).
- El servidor arranca sin `JWT_SECRET` y falla recién al loguear.
- `DB_SSL` desactiva la verificación del certificado (`rejectUnauthorized: false`).
- Pedidos anónimos del portal descuentan stock sin límite: un bot puede vaciar el stock disponible.
- `xlsx` (npm) tiene vulnerabilidades altas sin parche (prototype pollution, ReDoS) y procesa archivos subidos por usuarios. **Resuelto en la etapa 7** (reemplazado por `read-excel-file`). `cloudinary` vulnerable y **no se usa**.
- `backend/node_modules` (8.011 archivos) está versionado en git.

**Lógica de negocio**
- Cambio de estado de pedidos sin máquina de estados: se puede volver de ENTREGADO a CONFIRMADO o "reconfirmar" un pedido ya despachado sin control de rol.
- Registrar un cobro en la hoja de ruta sobre un pedido de **contado** acreditaba la cuenta corriente del comercio (le quedaba saldo a favor sin haber tenido deuda), y la rendición del camión no contaba esos cobros.
- La hoja de ruta filtra estados inexistentes (`PREPARADO`, `EN_REPARTO`) y omite `EN_PREPARACION`.
- `max_preventistas` se guarda pero no se aplica; **no existe gestión de usuarios** (la distribuidora no puede crear preventistas ni repartidores).
- El add-on de IA (`has_ai_addon`) no se valida en el backend: cualquier plan consume Gemini.
- `audit_logs` se muestra en el tablero pero nada lo escribe.
- Número de pedido aleatorio (`PED-<7 dígitos>-<3>`) con riesgo de colisión y sin correlatividad.
- El error de validación del Excel se pierde: el handler no devuelve `validationErrors`, el usuario ve "Se encontraron 12 errores" sin saber cuáles.
- Sin paginación: clientes y productos se traen completos; pedidos se cortan en 200 sin aviso.

**Frontend / UX**
- El menú muestra todas las secciones a todos los roles (un preventista entra al Tablero y recibe 403 silencioso).
- "Volver a SuperAdmin" llama a `exitSupportMode`, que no existe: la impersonación queda activa.
- El portal B2B lee `bootstrap.theme.*` y `bootstrap.distribuidora.*`, pero el backend devuelve campos planos → **el "Modo Camaleón" (colores, logo, nombre) nunca se aplica** en la tienda.
- Feedback con `alert()`/`prompt()` nativos; errores silenciados con `catch(() => {})`.
- Código muerto: `TenantContext`, `offlineStore` (el "offline-first" anunciado no está conectado), `App.css` de plantilla Vite, `backend/src/config/api.js` (copia del cliente axios del frontend).
- 8 errores de ESLint (`set-state-in-effect`, dependencias de hooks).
- `index.html` en `lang="en"`.

**Arquitectura / operación**
- No hay esquema SQL ni migraciones en el repo: imposible levantar un entorno nuevo o saber qué columnas existen.
- Lógica de negocio dentro de archivos de rutas (IA, devoluciones, reparto, facturación).
- Sin tests, sin CI, sin `.env.example`, sin README de backend.

## 5. Comparación con el mercado

| Capacidad | Líderes (Pepperi, Repsly, SimplyDepo, soluciones locales de preventa/reparto) | GestorMayorista hoy |
|---|---|---|
| Toma de pedidos offline en ruta | Estándar | Código existe, no conectado |
| Portal B2B / eCommerce mayorista | Estándar | Existe, roto (C3) |
| Precios por cliente / promociones / combos | Estándar (trade promotions) | 3 listas fijas |
| Stock por camión y conciliación al cierre | Estándar en soluciones de reparto | Rendición solo de dinero |
| Factura electrónica real | Obligatoria en Argentina | Simulada (C5) |
| Ruteo / GPS / prueba de entrega | Frecuente | No |
| Analítica de ventas | Estándar | KPIs básicos |
| Integraciones / API | Frecuente | No |
| IA sobre WhatsApp | Diferencial | Sí (texto → pedido) ✔ |
| Listas de proveedor con IA | Diferencial | Sí ✔ |

**Diferenciales reales a potenciar:** pedido desde WhatsApp con IA, actualización de precios desde lista de proveedor, portal con marca propia, foco 100 % en la distribuidora argentina (cuenta corriente, ARCA, preventista/repartidor).

## 6. Plan de transformación priorizado

**Etapa 1 — Que lo que existe funcione y sea seguro (entregada: ver `docs/CAMBIOS.md`)**
C1–C8, rate limiting, cabeceras de seguridad, CORS estricto configurable, máquina de estados de pedidos, auditoría real, errores de Excel visibles, menú por rol, branding del portal, limpieza de repo y dependencias, tests automatizados.

**Etapa 2 — Operación completa**
Gestión de usuarios y roles con límite por plan · configuración de la distribuidora (logo, colores, datos bancarios, pedido mínimo) · numeración correlativa de pedidos · paginación y búsqueda server-side · preventa offline real (PWA + cola de sincronización) · stock por camión y conciliación de mercadería en la rendición.

**Etapa 3 — Facturación y finanzas**
Integración real WSAA + WSFEv1 (homologación primero, certificado por distribuidora) · notas de crédito electrónicas por devolución · recibos de cobranza en PDF · antigüedad de deuda y estado de cuenta enviable por WhatsApp.

**Etapa 4 — Inteligencia**
Sugerencia de reposición por rotación · detección de anomalías (diferencias de caja, descuentos atípicos, clientes que dejan de comprar) · resumen semanal automático para el dueño · asistente de pedidos por WhatsApp (Business API) con confirmación.

**Etapa 5 — Comercialización**
Onboarding guiado con datos de ejemplo · planes y límites aplicados por código · métricas de uso por tenant para el SuperAdmin · API pública y webhooks · documentación para el cliente.

## 7. Visión

El sistema operativo de la distribuidora argentina chica y mediana: el preventista vende sin señal, el comercio repone solo desde el portal o por WhatsApp, el depósito arma la carga en un clic, el repartidor cobra y rinde desde el celular, la factura sale con CAE real y el dueño recibe cada lunes qué cobrar, qué reponer y qué clientes está perdiendo.

## 8. Decisiones que requieren autorización del dueño

1. ~~**Esquema de base de datos**~~ Resuelto: está versionado en `backend/db/schema.sql` a partir del respaldo del 10/12/2026.
1b. **Bot de WhatsApp externo:** escribe pedidos directo en esta base sin pasar por las reglas del sistema (no debita la cuenta corriente). Hay que definir si pasa a usar la API o si se integra al producto.
2. **ARCA real:** requiere certificado X.509 por distribuidora (homologación y producción) y definir quién lo tramita.
3. **Proveedor de IA:** el modelo configurado (`gemini-3.8-flash`) tiene costo por uso; conviene definir el límite por plan.
4. **Reglas comerciales:** en esta entrega el preventista queda limitado a la lista de precios del comercio (solo ADMIN puede aplicar otra). Confirmar que es la regla deseada.
