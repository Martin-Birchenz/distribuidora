import { Link } from "react-router-dom";
import { MarcaLogo } from "../../components/Marca";
import { EMAIL } from "../../utils/contacto";

const ACTUALIZADO = "diciembre de 2026";

const TERMINOS = {
  titulo: "Términos y condiciones",
  secciones: [
    ["Qué es", ["GestorMayorista es un sistema de gestión para distribuidoras mayoristas, ofrecido por MB Software desde Argentina. Al usarlo, la distribuidora acepta estos términos."]],
    ["Tu cuenta", ["La distribuidora decide quién entra y con qué permisos, y responde por lo que hagan sus usuarios.", "Cada persona tiene que usar su propio usuario y cuidar su contraseña. Si sospechás de un acceso indebido, cambiala y avisanos."]],
    ["Abono", ["El precio y los módulos incluidos son los acordados con cada distribuidora.", "Si el abono vence, hay unos días de gracia y después el sistema queda en modo consulta: se puede ver la información, pero no cargar pedidos, presupuestos ni compras hasta regularizar el pago."]],
    ["Tus datos son tuyos", ["La información que carga la distribuidora le pertenece. MB Software la usa solo para prestar el servicio, dar soporte y cumplir la ley.", "Si dejás de usar el sistema, podés pedir una copia de tus datos o que se eliminen."]],
    ["Facturación electrónica", ["Los comprobantes se autorizan en ARCA con los datos que carga la distribuidora, que es la responsable de que sean correctos y de sus obligaciones impositivas. Ante la duda, consultá a tu contador."]],
    ["Inteligencia artificial", ["El asistente y las sugerencias pueden equivocarse. Son una ayuda: revisá los datos importantes antes de decidir."]],
    ["Información del BCRA", ["La consulta de deudas y cheques rechazados muestra datos públicos del Banco Central de la República Argentina, que pueden tener demora. Es informativa y solo se puede usar para evaluar si darle crédito a un comercio."]],
    ["Disponibilidad", ["Trabajamos para que el sistema esté siempre disponible, pero puede haber cortes por mantenimiento o por fallas de servicios de terceros, como ARCA, Mercado Pago, el BCRA o los proveedores de internet y alojamiento."]],
    ["Uso indebido", ["No se puede usar el sistema para actividades ilegales, intentar entrar a datos de otras distribuidoras ni afectar su funcionamiento. En esos casos podemos suspender la cuenta."]],
    ["Cambios y ley aplicable", ["Si cambiamos algo importante de estos términos, lo vamos a avisar. Se rigen por las leyes de la República Argentina."]],
  ],
};

const PRIVACIDAD = {
  titulo: "Política de privacidad",
  secciones: [
    ["Quién es responsable", ["Cada distribuidora es responsable de los datos de sus comercios, proveedores y empleados. MB Software los trata por cuenta de ella, para que el sistema funcione."]],
    ["Qué datos se guardan", ["De los usuarios: nombre, correo, teléfono, rol, contraseña cifrada y un registro de las acciones importantes.", "De los comercios: nombre, CUIT, dirección, teléfono, ubicación si se la carga, pedidos, pagos, cheques y saldo.", "De la distribuidora: datos fiscales, artículos, precios, ventas y movimientos de dinero."]],
    ["Para qué se usan", ["Para gestionar pedidos, entregas, cobros y facturas, dar soporte y mantener la seguridad. No vendemos datos ni los usamos para publicidad."]],
    [
      "Con quién se comparten",
      [
        "Solo con los servicios necesarios para que el sistema funcione, y según lo que use cada distribuidora:",
        "• Alojamiento del sistema y de la base de datos: Vercel, Render y Aiven.",
        "• Facturación electrónica: ARCA.",
        "• Deudas y cheques rechazados: el BCRA recibe el CUIT consultado. El resultado no se guarda.",
        "• Cobros con link: Mercado Pago.",
        "• Funciones de inteligencia artificial: Google (Gemini) recibe la pregunta y los datos necesarios para responderla, que pueden incluir nombres de comercios, teléfonos, saldos y ventas.",
        "• Correos del sistema: Resend.",
        "Algunos de estos proveedores pueden procesar los datos fuera de Argentina.",
      ],
    ],
    ["En tu navegador", ["Guardamos tu sesión, algunas preferencias y, para trabajar sin señal, el catálogo y los pedidos sin enviar. No usamos cookies de publicidad ni de seguimiento."]],
    ["Seguridad", ["Las conexiones van cifradas, cada distribuidora ve solo sus datos y cada usuario solo lo que permite su rol. Ningún sistema es infalible: si un incidente afecta tus datos, te vamos a avisar."]],
    ["Cuánto tiempo se guardan", ["Mientras la cuenta esté activa y el tiempo que exijan las leyes, por ejemplo para los comprobantes fiscales."]],
    [
      "Tus derechos",
      [
        "Podés pedir acceder a tus datos personales, corregirlos o eliminarlos (Ley 25.326). Si sos cliente de una distribuidora, pedíselo primero a ella.",
        "La Agencia de Acceso a la Información Pública, órgano de control de la Ley 25.326, recibe las denuncias y reclamos de quienes vean afectados sus derechos por incumplimiento de las normas de protección de datos personales.",
      ],
    ],
  ],
};

export default function LegalPage({ tipo }) {
  const doc = tipo === "privacidad" ? PRIVACIDAD : TERMINOS;
  return (
    <div className="tema-df min-h-screen flex flex-col">
      <header className="bg-[#16191D] px-4 min-h-11 flex items-center">
        <Link to="/promo" aria-label="Ir a la página de GestorMayorista">
          <MarcaLogo />
        </Link>
        <Link to={tipo === "privacidad" ? "/terminos" : "/privacidad"} className="ml-auto text-xs text-white/70 hover:text-white">
          {tipo === "privacidad" ? TERMINOS.titulo : PRIVACIDAD.titulo}
        </Link>
      </header>
      <main className="w-full max-w-2xl mx-auto px-4 py-8 space-y-6 text-sm text-slate-700">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{doc.titulo}</h1>
          <p className="text-xs text-slate-500 mt-1">Última actualización: {ACTUALIZADO}</p>
        </div>
        {doc.secciones.map(([titulo, parrafos]) => (
          <section key={titulo} className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">{titulo}</h2>
            {parrafos.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </section>
        ))}
        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-900">Contacto</h2>
          <p>
            Por cualquier consulta, escribinos a{" "}
            <a href={`mailto:${EMAIL}`} className="text-indigo-700 underline">
              {EMAIL}
            </a>
            .
          </p>
        </section>
      </main>
    </div>
  );
}
