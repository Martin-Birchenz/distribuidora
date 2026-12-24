# Respaldo de la base de datos

## Hacer un respaldo (1 minuto)

1. Abrí una terminal en la carpeta `backend`.
2. Revisá que el archivo `.env` apunte a la base que querés respaldar (la de Aiven).
3. Ejecutá:

```
node scripts/backup-db.js
```

Crea un archivo como `backups/gestormayorista-2026-12-15_1130.sql.gz` con **todas** las tablas y datos. Al terminar te dice cuántas tablas y filas guardó. El script **solo lee** la base, no cambia nada.

- Guarda automáticamente los **últimos 8** respaldos y borra los más viejos. Se cambia con `--guardar=12`.
- Para guardarlo en otra carpeta (por ejemplo un pendrive o Google Drive): `node scripts/backup-db.js --carpeta=D:\respaldos`.
- La carpeta `backups` está excluida de Git: los respaldos tienen datos reales de los clientes, **nunca los subas a GitHub**.

## Hacerlo solo cada semana (Windows)

1. Abrí el **Programador de tareas** de Windows → *Crear tarea básica*.
2. Frecuencia: semanal (por ejemplo, domingo a la noche).
3. Acción: *Iniciar un programa* → programa: `node`, argumentos: `scripts/backup-db.js`, iniciar en: la ruta completa de la carpeta `backend`.

La computadora tiene que estar prendida a esa hora. Si no, la tarea corre cuando vuelva a encenderse (activá "ejecutar lo antes posible si se pasó una programación").

## Hacerlo solo cada semana (Mac)

En la Mac de Martín ya está programado: todos los lunes a las 10, en `~/Respaldos/GestorMayorista`, con las últimas 12 copias. Si la Mac está dormida, corre al despertarla; si está apagada, se saltea esa semana.

- Hacer uno ahora: `launchctl kickstart gui/$(id -u)/com.mbsoftware.gestormayorista.respaldo`
- Ver cómo salió: `cat ~/Respaldos/GestorMayorista/respaldo.log`
- Apagarlo: `launchctl bootout gui/$(id -u)/com.mbsoftware.gestormayorista.respaldo` y borrar `~/Library/LaunchAgents/com.mbsoftware.gestormayorista.respaldo.plist`

Si se mueve la carpeta del proyecto hay que corregir la ruta en ese archivo.

## Además: los respaldos de Aiven

Aiven hace copias propias (depende del plan). En la consola de Aiven → tu servicio MySQL → *Backups* podés ver cuántas hay y de qué fecha. Conviene tener **las dos cosas**: la de Aiven y esta, que queda en tu poder.

## Volver atrás (restaurar)

**Atención: restaurar reemplaza las tablas actuales por las del respaldo.** Hacelo solo si hace falta, y de preferencia primero en una base de prueba.

1. Descomprimí el `.sql.gz` (con 7-Zip, o `gunzip archivo.sql.gz`). Queda un `.sql`.
2. En MySQL Workbench: *File → Run SQL Script…* → elegí el `.sql` → conectá a la base y ejecutá.
   O por terminal: `mysql -h HOST -P PUERTO -u USUARIO -p --ssl-mode=REQUIRED NOMBRE_BASE < archivo.sql`

## Probar que el respaldo sirve

Un respaldo que nunca se probó no es una garantía. Una vez, restauralo en una base de prueba vacía y fijate que las tablas y los datos estén.
