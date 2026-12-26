// La base guarda la hora en UTC: de 21 a 24 h ya es "mañana". Acá se pasa a hora argentina.
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
// Fragmentos SQL, sin importar la zona de la conexión.
// enAR: de una columna o NOW() a hora argentina. deAR: de un límite en hora argentina a la hora de la base
// (se convierte el límite y no la columna, así se sigue usando el índice).
const enAR = (sql) => `CONVERT_TZ(${sql}, @@session.time_zone, '-03:00')`;
const deAR = (sql) => `CONVERT_TZ(${sql}, '-03:00', @@session.time_zone)`;

module.exports = { hoyAR, enAR, deAR };
