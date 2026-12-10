import { useState } from "react";
import { Link } from "react-router-dom";
import {
  PackageCheck,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Truck,
  Wallet,
  Package,
  ShoppingBag,
  Globe,
  Bot,
  Smartphone,
  ShieldCheck,
  FileCheck2,
  ChevronDown,
  MessageCircle,
  Mail,
  ExternalLink,
  Play,
  Send,
} from "lucide-react";

const WHATSAPP_NUMBER = "5491176850348";
const WHATSAPP_DEFAULT_MSG = encodeURIComponent(
  "Hola Martín, vi la plataforma para distribuidoras de MB Software y me gustaría coordinar una demostración.",
);

const FUNCIONALIDADES = [
  {
    icon: ShoppingBag,
    nombre: "Toma de pedidos y preventa",
    descripcion:
      "Carga ágil de pedidos desde celular o computadora con selección de comercio, lista de precios y notas de entrega.",
    beneficio:
      "Elimina planillas sueltas y errores de transcripción entre la calle y el depósito.",
  },
  {
    icon: Package,
    nombre: "Catálogo y listas de precios",
    descripcion:
      "Administración centralizada por SKU con listas Minorista, Mayorista y Especial asignadas a cada cliente.",
    beneficio:
      "Garantiza que cada comercio reciba exactamente el precio acordado sin cálculos manuales.",
  },
  {
    icon: ShieldCheck,
    nombre: "Control de stock en tiempo real",
    descripcion:
      "Validación previa de disponibilidad, descuento automático al confirmar pedidos y reposición ante cancelaciones.",
    beneficio:
      "Evita vender mercadería sin existencia real y reduce quiebres de entrega.",
  },
  {
    icon: Wallet,
    nombre: "Cuentas corrientes y límites de crédito",
    descripcion:
      "Registro de saldos por comercio, historial de movimientos y retención automática para aprobación cuando se supera el límite.",
    beneficio:
      "Control financiero claro antes de despachar mercadería a cuenta corriente.",
  },
  {
    icon: Truck,
    nombre: "Hoja de carga, reparto y remitos",
    descripcion:
      "Consolidación de bultos para depósito, asignación de camiones por lote y emisión de remitos en formato A4 o ticket.",
    beneficio:
      "Acelera el armado de camiones y ordena la entrega por zona de reparto.",
  },
  {
    icon: FileCheck2,
    nombre: "Devoluciones y facturación ARCA (en integración)",
    descripcion:
      "Devoluciones parciales o totales con impacto automático en stock y saldo. La emisión de comprobantes con CAE de ARCA está en etapa de integración.",
    beneficio:
      "Cierra el circuito administrativo y fiscal desde el mismo panel operativo.",
  },
];

const FAQS = [
  {
    q: "¿Cómo funciona la plataforma?",
    a: "Es un sistema web multiempresa en la nube. Tu distribuidora accede con sus propios usuarios (Administración y Preventistas) para cargar clientes, catálogo, precios y stock, tomar pedidos y organizar el reparto y la facturación desde un solo lugar.",
  },
  {
    q: "¿Puedo usarlo desde el celular?",
    a: "Sí. Toda la interfaz operativa está diseñada para funcionar tanto en celulares y tablets (ideal para preventistas en la calle o control rápido) como en computadoras de oficina y depósito.",
  },
  {
    q: "¿Qué modalidades existen?",
    a: "Podés contratar el Plan Core (operación interna completa con preventistas, stock, cuentas corrientes, reparto y remitos) o el Plan Full, que suma un portal web público propio con los colores y el nombre de tu distribuidora para que tus clientes carguen pedidos online.",
  },
  {
    q: "¿Se puede integrar atención por WhatsApp con Inteligencia Artificial?",
    a: "Como módulo opcional, la IA ya interpreta los pedidos que te llegan por WhatsApp: pegás el mensaje y arma el carrito con tu catálogo, precios y stock reales. La atención automática directa en WhatsApp está en desarrollo.",
  },
  {
    q: "¿Cómo es la puesta en marcha y el soporte?",
    a: "Configuramos el entorno independiente de tu empresa, cargamos la estructura inicial de listas y usuarios, y acompañamos a tu equipo en el arranque con soporte directo de MB Software.",
  },
  {
    q: "¿Cuánto cuesta y cómo puedo verlo funcionando?",
    a: "El valor depende de la modalidad elegida (Plan Core o Plan Full) y la cantidad de preventistas activos. Podés solicitar una demostración en vivo sin cargo para verlo operando y recibir una propuesta a medida.",
  },
];

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState(0);
  const [form, setForm] = useState({
    nombre: "",
    empresa: "",
    telefono: "",
    modalidad: "Plan Full (Operación + Portal Web)",
    mensaje: "",
  });
  const [enviado, setEnviado] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    const texto = [
      `Hola Martín, solicito una demostración del sistema para distribuidoras de MB Software.`,
      `• Nombre: ${form.nombre}`,
      `• Empresa: ${form.empresa}`,
      `• Teléfono: ${form.telefono}`,
      `• Interés: ${form.modalidad}`,
      form.mensaje ? `• Consulta: ${form.mensaje}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    setEnviado(true);
    window.open(
      `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(texto)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-amber-500 selection:text-slate-950">
      {/* Navbar */}
      <header className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#inicio" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
              <PackageCheck className="w-5 h-5" />
            </div>
            <div className="truncate">
              <span className="font-extrabold text-white tracking-tight text-sm sm:text-base block leading-none">
                MB Software
              </span>
              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-400 block mt-0.5">
                Gestión para Distribuidoras
              </span>
            </div>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-300">
            <a href="#problemas" className="hover:text-amber-400 transition">
              Soluciones
            </a>
            <a
              href="#funcionalidades"
              className="hover:text-amber-400 transition"
            >
              Módulos
            </a>
            <a href="#modalidades" className="hover:text-amber-400 transition">
              Modalidades
            </a>
            <a href="#faq" className="hover:text-amber-400 transition">
              Preguntas frecuentes
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/login"
              className="px-3.5 py-2 rounded-xl border border-slate-700 hover:border-slate-500 text-slate-200 text-xs font-bold transition"
            >
              Ingresar
            </Link>
            <a
              href="#demo"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold transition shadow-sm"
            >
              Solicitar demo
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section
        id="inicio"
        className="relative overflow-hidden border-b border-slate-800/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-amber-400 text-[11px] font-bold uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Plataforma B2B Multi-Empresa en la Nube
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.12]">
              Ordená tus pedidos, stock, cuentas corrientes y reparto en{" "}
              <span className="text-amber-400">un solo sistema.</span>
            </h1>

            <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
              Software de gestión comercial y logística diseñado para
              distribuidoras mayoristas y minoristas. Conectá preventistas en la
              calle, depósito, administración, reparto y portal web para
              clientes sin planillas dispersas.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <a
                href="#demo"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-sm transition shadow-lg"
              >
                Solicitar una demostración
                <ArrowRight className="w-4 h-4" />
              </a>

              <a
                href="#como-funciona"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white font-bold text-sm transition"
              >
                Ver cómo funciona
              </a>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-800/80 text-xs">
              <div>
                <p className="font-extrabold text-white">100% Web y Móvil</p>
                <p className="text-slate-400 mt-0.5">
                  Sin instalaciones locales
                </p>
              </div>
              <div>
                <p className="font-extrabold text-white">Entorno propio</p>
                <p className="text-slate-400 mt-0.5">
                  Datos aislados por empresa
                </p>
              </div>
              <div>
                <p className="font-extrabold text-white">Portal B2B + IA</p>
                <p className="text-slate-400 mt-0.5">
                  Tienda y WhatsApp opcionales
                </p>
              </div>
            </div>
          </div>

          {/* Mockup realista del sistema */}
          <div className="lg:col-span-5">
            <div className="bg-slate-900 rounded-3xl border border-slate-800 p-4 shadow-2xl space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  <span className="text-[11px] font-mono text-slate-400 ml-2">
                    Panel Operativo • Reparto y Pedidos
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 text-[10px] font-bold">
                  EN VIVO
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">
                    Listas
                  </p>
                  <p className="text-sm font-extrabold text-white mt-1">
                    3 niveles
                  </p>
                  <p className="text-[10px] text-amber-400 mt-0.5">
                    Min / May / Esp
                  </p>
                </div>
                <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">
                    Crédito
                  </p>
                  <p className="text-sm font-extrabold text-white mt-1">
                    Control CC
                  </p>
                  <p className="text-[10px] text-emerald-400 mt-0.5">
                    Límite activo
                  </p>
                </div>
                <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">
                    Despacho
                  </p>
                  <p className="text-sm font-extrabold text-white mt-1">
                    Hoja Carga
                  </p>
                  <p className="text-[10px] text-sky-400 mt-0.5">
                    A4 / Ticket
                  </p>
                </div>
              </div>

              <div className="bg-white text-slate-900 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                  <span className="font-extrabold text-slate-900">
                    Flujo de pedido integrado
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                    CONFIRMADO
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between bg-slate-50 px-2.5 py-2 rounded-xl">
                    <span className="font-semibold text-slate-700">
                      1. Toma de pedido (Preventa / Web)
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 px-2.5 py-2 rounded-xl">
                    <span className="font-semibold text-slate-700">
                      2. Validación de stock y límite CC
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 px-2.5 py-2 rounded-xl">
                    <span className="font-semibold text-slate-700">
                      3. Consolidación de camión y remito
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Problema y solución */}
      <section
        id="problemas"
        className="py-16 sm:py-20 bg-slate-900/50 border-b border-slate-800/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Del desorden operativo al control diario
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Problemas reales de una distribuidora y cómo los resuelve el
              sistema
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 text-[11px] font-bold">
                Problema habitual
              </span>
              <h3 className="text-lg font-extrabold text-white">
                Pedidos por mensaje, papel o Excel desactualizado
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Cuando varios preventistas toman pedidos sin ver el stock real,
                se prometen bultos que no están en depósito o se aplican precios
                viejos.
              </p>
              <div className="pt-3 border-t border-slate-800 text-xs text-emerald-400 font-semibold">
                Solución: catálogo único con stock descontado al confirmar y
                listas de precios asignadas por comercio.
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 text-[11px] font-bold">
                Problema habitual
              </span>
              <h3 className="text-lg font-extrabold text-white">
                Cuentas corrientes sin freno ni trazabilidad
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Entregar mercadería fiada sin controlar el saldo acumulado
                expone la caja de la distribuidora y dificulta conciliar pagos y
                devoluciones.
              </p>
              <div className="pt-3 border-t border-slate-800 text-xs text-emerald-400 font-semibold">
                Solución: cuenta corriente con historial de débitos/créditos y
                retención automática si supera el límite configurado.
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 text-[11px] font-bold">
                Problema habitual
              </span>
              <h3 className="text-lg font-extrabold text-white">
                Armado lento de camiones, remitos y facturación
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Sumar a mano cuántos bultos de cada producto hay que bajar para
                el reparto consume horas antes de cada salida.
              </p>
              <div className="pt-3 border-t border-slate-800 text-xs text-emerald-400 font-semibold">
                Solución: comanda consolidada de depósito, asignación de camión
                en lote y remitos A4/ticket.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Demostración del sistema */}
      <section
        id="como-funciona"
        className="py-16 sm:py-20 border-b border-slate-800/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Recorrido guiado
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
              Mirá cómo opera el circuito completo en minutos
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Desde que un preventista o un comercio carga un pedido hasta que
              depósito imprime la hoja de carga consolidada y administración
              emite los comprobantes.
            </p>
            <ul className="space-y-2 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                Interfaz clara para administración, depósito y preventistas
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                Acceso rápido desde celular o computadora
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                Demostración personalizada en vivo con casos de tu rubro
              </li>
            </ul>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col items-center justify-center text-center min-h-[280px] relative overflow-hidden">
              <div className="w-16 h-16 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg mb-4">
                <Play className="w-7 h-7 fill-current ml-0.5" />
              </div>
              <h3 className="text-lg font-extrabold text-white">
                Demostración interactiva en vivo
              </h3>
              <p className="text-xs text-slate-400 max-w-md mt-1.5 leading-relaxed">
                Coordiná una sesión de 10 minutos por videollamada o presencial
                en Entre Ríos para recorrer el panel real, el portal B2B y el
                flujo de reparto.
              </p>
              <a
                href={`https://wa.me/${WHATSAPP_NUMBER}?text=${WHATSAPP_DEFAULT_MSG}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold transition"
              >
                <MessageCircle className="w-4 h-4" />
                Pedir demo guiada por WhatsApp
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Funcionalidades principales */}
      <section
        id="funcionalidades"
        className="py-16 sm:py-20 bg-slate-900/40 border-b border-slate-800/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Módulos implementados
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Todo lo que necesitás para operar tu distribuidora
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {FUNCIONALIDADES.map((fn) => {
              const Icon = fn.icon;
              return (
                <div
                  key={fn.nombre}
                  className="bg-slate-900 border border-slate-800 hover:border-amber-500/40 rounded-3xl p-6 flex flex-col justify-between transition"
                >
                  <div className="space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-extrabold text-white">
                      {fn.nombre}
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {fn.descripcion}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-800 text-xs text-amber-400 font-semibold">
                    Beneficio: {fn.beneficio}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Experiencia visual / Multi-dispositivo */}
      <section className="py-16 sm:py-20 border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Diseño operativo y multi-canal
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Pensado para oficina, depósito, preventa móvil y tus clientes
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-slate-800 text-amber-400 flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold text-white">
                Panel Administrativo y Depósito
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Tablero general, aprobación de crédito, consolidación de carga
                por camión, impresión de remitos y rendición de caja.
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-slate-800 text-amber-400 flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold text-white">
                Interfaz Móvil para Preventistas
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Carga rápida de pedidos desde el celular durante la visita al
                comercio, con cálculo automático según la lista asignada.
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-slate-800 text-amber-400 flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold text-white">
                Portal Web B2B Personalizable
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Cada distribuidora con Plan Full dispone de su propia URL y
                colores corporativos para que sus comercios realicen pedidos
                online.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Modalidades y personalización */}
      <section
        id="modalidades"
        className="py-16 sm:py-20 bg-slate-900/50 border-b border-slate-800/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Arquitectura Multi-Tenant
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Modalidades adaptadas al tamaño de tu operación
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <span className="inline-block px-3 py-1 rounded-full bg-slate-800 text-slate-200 text-xs font-bold">
                  PLAN CORE
                </span>
                <h3 className="text-xl font-extrabold text-white">
                  Operación Interna Completa
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ideal para distribuidoras que gestionan ventas con su equipo
                  de preventistas, depósito y administración.
                </p>
                <ul className="space-y-2 pt-2 text-xs text-slate-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Entorno independiente y seguro para tu empresa
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Catálogo, stock, 3 listas de precios y cuentas corrientes
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Hoja de carga, remitos A4/ticket y rendición de caja
                  </li>
                </ul>
              </div>
              <a
                href="#demo"
                className="w-full py-3 rounded-xl border border-slate-700 hover:border-amber-500 text-center text-xs font-extrabold text-white transition"
              >
                Consultar Plan Core
              </a>
            </div>

            <div className="bg-slate-900 border-2 border-amber-500 rounded-3xl p-6 flex flex-col justify-between space-y-6 shadow-xl">
              <div className="space-y-3">
                <span className="inline-block px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-xs font-extrabold">
                  PLAN FULL • MÁS ELEGIDO
                </span>
                <h3 className="text-xl font-extrabold text-white">
                  Operación + Portal Web B2B
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Todo el Plan Core más tu propia tienda mayorista online con la
                  identidad visual de tu distribuidora.
                </p>
                <ul className="space-y-2 pt-2 text-xs text-slate-200">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Todo lo incluido en el Plan Core
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Portal público propio con tus colores y marca
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    Recepción de pedidos online de tus comercios las 24 hs
                  </li>
                </ul>
              </div>
              <a
                href="#demo"
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-center text-xs font-extrabold text-slate-950 transition"
              >
                Solicitar demo Plan Full
              </a>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-bold">
                  <Bot className="w-3.5 h-3.5" />
                  MÓDULO OPCIONAL
                </span>
                <h3 className="text-xl font-extrabold text-white">
                  Pedidos de WhatsApp con IA
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Pegá el mensaje del cliente y la IA arma el pedido con tu
                  catálogo y stock reales. Revisás y confirmás en un clic.
                </p>
                <ul className="space-y-2 pt-2 text-xs text-slate-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    Interpretación de pedidos por texto o audio
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    Precios según la lista asignada al comercio
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    Ingreso directo al panel listo para preparar
                  </li>
                </ul>
              </div>
              <a
                href="#demo"
                className="w-full py-3 rounded-xl border border-slate-700 hover:border-emerald-500 text-center text-xs font-extrabold text-white transition"
              >
                Consultar integración IA
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Preguntas frecuentes */}
      <section id="faq" className="py-16 sm:py-20 border-b border-slate-800/80">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Dudas habituales
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Preguntas frecuentes
            </h2>
          </div>

          <div className="space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <span className="font-bold text-sm text-white">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-amber-400 shrink-0 transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs text-slate-300 leading-relaxed border-t border-slate-800/70 pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA Final + Formulario de contacto */}
      <section id="demo" className="py-16 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-5">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Hablemos de tu distribuidora
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
              Solicitá una demostración sin compromiso
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Te mostramos el sistema funcionando paso a paso y evaluamos qué
              modalidad se adapta mejor a tu equipo de preventa, depósito y
              administración.
            </p>

            <div className="space-y-3 pt-2 text-xs text-slate-300">
              <a
                href={`https://wa.me/${WHATSAPP_NUMBER}?text=${WHATSAPP_DEFAULT_MSG}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800 hover:border-amber-500/50 transition"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-white">WhatsApp directo</p>
                  <p className="text-slate-400">+54 9 11 7685-0348</p>
                </div>
              </a>

              <a
                href="mailto:birchenzmartin@gmail.com"
                className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800 hover:border-amber-500/50 transition"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold text-white">Correo electrónico</p>
                  <p className="text-slate-400">birchenzmartin@gmail.com</p>
                </div>
              </a>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-800">
              <div className="bg-slate-900 px-6 py-4 border-b border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                  Contacto comercial • MB Software
                </p>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  Coordinar demostración
                </h3>
              </div>

              <form onSubmit={handleSubmit} className="p-6 space-y-4">
                {enviado && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                    ¡Listo! Abrimos WhatsApp con tu consulta preparada para
                    coordinar la demostración.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tu nombre *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.nombre}
                      onChange={(e) =>
                        setForm({ ...form, nombre: e.target.value })
                      }
                      placeholder="Ej: Juan Pérez"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nombre de la distribuidora *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.empresa}
                      onChange={(e) =>
                        setForm({ ...form, empresa: e.target.value })
                      }
                      placeholder="Ej: Distribuidora del Centro"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Teléfono / WhatsApp *
                    </label>
                    <input
                      type="tel"
                      required
                      value={form.telefono}
                      onChange={(e) =>
                        setForm({ ...form, telefono: e.target.value })
                      }
                      placeholder="Ej: 3435 123456"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Modalidad de interés
                    </label>
                    <select
                      value={form.modalidad}
                      onChange={(e) =>
                        setForm({ ...form, modalidad: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    >
                      <option value="Plan Core (Operación Interna)">
                        Plan Core (Operación Interna)
                      </option>
                      <option value="Plan Full (Operación + Portal Web)">
                        Plan Full (Operación + Portal Web)
                      </option>
                      <option value="Plan Full + Chatbot IA WhatsApp">
                        Plan Full + Chatbot IA WhatsApp
                      </option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Comentario opcional
                  </label>
                  <textarea
                    rows="3"
                    value={form.mensaje}
                    onChange={(e) =>
                      setForm({ ...form, mensaje: e.target.value })
                    }
                    placeholder="Contanos cuántos preventistas o repartos manejan actualmente..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-sm cursor-pointer transition shadow-sm inline-flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  Enviar consulta por WhatsApp
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-slate-900 border-t border-slate-800 py-8 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center">
              <PackageCheck className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-white">MB Software</span> •
              Plataforma de Gestión para Distribuidoras
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <a
              href="https://mbsoftware.com.ar"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-amber-400 inline-flex items-center gap-1 transition"
            >
              mbsoftware.com.ar <ExternalLink className="w-3 h-3" />
            </a>
            <span>•</span>
            <a
              href="https://instagram.com/birchenz_martin_"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-amber-400 transition"
            >
              @birchenz_martin_
            </a>
            <span>•</span>
            <Link to="/login" className="hover:text-white transition">
              Acceso clientes
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
