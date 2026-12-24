require("dotenv").config({ quiet: true });

const REQUIRED_ENV = ["JWT_SECRET", "DB_HOST", "DB_USER", "DB_NAME"];
const faltantes = REQUIRED_ENV.filter((k) => !process.env[k]);
if (faltantes.length > 0) {
  console.error(
    `Faltan variables de entorno obligatorias: ${faltantes.join(", ")}. Ver backend/.env.example`,
  );
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn(
    "[seguridad] JWT_SECRET tiene menos de 32 caracteres. Generá uno con: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"",
  );
}

const app = require("./src/app");
const pool = require("./src/config/db");
const { avisarError } = require("./src/services/alertas.service");

// Igual que sin este control, el proceso termina (el hosting lo levanta de nuevo), pero antes avisa
for (const evento of ["uncaughtException", "unhandledRejection"]) {
  process.on(evento, async (err) => {
    console.error(`[${evento}]`, err);
    await avisarError(evento, err);
    process.exit(1);
  });
}

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    const connection = await pool.getConnection();
    console.log("Conectado exitosamente a MySQL.");
    connection.release();

    app.listen(PORT, () => {
      console.log(`Servidor corriendo en http://localhost:${PORT}`);
    });
    // Seguir el dólar automáticamente (migración 022); DOLAR_API_URL=off lo apaga
    require("./src/services/dolar.service").iniciarAutomatico();
  } catch (error) {
    console.error("Error al conectar con MySQL:", error.message);
    process.exit(1);
  }
}

startServer();
