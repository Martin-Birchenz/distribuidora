# GestorMayorista

SaaS multiempresa para distribuidoras mayoristas: preventa, depósito, reparto, cuentas corrientes y portal B2B con la marca de cada distribuidora.

| Carpeta | Contenido |
|---|---|
| `backend/` | API REST · Node 20+ · Express 5 · MySQL (mysql2) · Zod · JWT |
| `frontend/` | Panel interno, consola SuperAdmin y portal B2B · React 19 · Vite · Tailwind 4 |
| `docs/` | Auditoría, plan de transformación y registro de cambios |

## Puesta en marcha local

```bash
# Backend
cd backend
cp .env.example .env        # completar DB_* y JWT_SECRET
npm install
npm run dev                 # http://localhost:3000/api/v1/health

# Frontend
cd frontend
cp .env.example .env.local
npm install
npm run dev                 # http://localhost:5173
```

El backend no arranca si faltan `JWT_SECRET`, `DB_HOST`, `DB_USER` o `DB_NAME`.

## Base de datos

- `backend/db/schema.sql`: estructura de la base de producción (sin datos). Sirve para crear una base de desarrollo.
- `backend/db/migrations/`: cambios de esquema numerados. Hay que aplicarlos en orden; ninguno borra datos.
- `backend/db/verificar_esquema.sql`: chequeo de solo lectura de columnas, ENUM y consistencia de las cuentas corrientes.

## Calidad

```bash
cd backend && npm test        # tests de API con base simulada (node:test)
cd frontend && npm run lint && npm run build
```

GitHub Actions corre las tres verificaciones en cada push a `main` y en cada pull request.

## Roles

| Rol | Acceso |
|---|---|
| SUPERADMIN | Consola de distribuidoras y modo soporte sobre cualquier distribuidora |
| ADMIN | Todo el panel de su distribuidora; aprueba crédito y aplica cualquier lista de precios |
| DEPOSITO | Pedidos, carga, hoja de ruta, catálogo y stock |
| PREVENTISTA | Toma de pedidos (con la lista del comercio) y cobranzas |
| REPARTIDOR | Hoja de ruta: marcar entregas y cobrar |

Los comercios del portal B2B usan un token distinto que **no** da acceso al panel interno.

## Documentación

- [`docs/AUDITORIA.md`](docs/AUDITORIA.md): diagnóstico, comparación con el mercado y plan por etapas.
- [`docs/CAMBIOS.md`](docs/CAMBIOS.md): qué se cambió, por qué y qué falta verificar en producción.
