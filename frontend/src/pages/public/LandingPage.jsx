import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Banknote,
  Bot,
  Check,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  FileCheck2,
  Globe,
  Landmark,
  Mail,
  Menu,
  MessageCircle,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  Truck,
  WifiOff,
  X,
} from "lucide-react";
import { MarcaLogo } from "../../components/Marca";
import { EMAIL, WHATSAPP_NUMBER } from "../../utils/contacto";

const wa = (texto) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(texto)}`;
const MENSAJE_DEMO = "Hola Martín, vi GestorMayorista y me gustaría coordinar una demostración para mi distribuidora.";

/** El recorrido de un pedido, de punta a punta. */
const RECORRIDO = [
  {
    icono: ShoppingCart,
    paso: "Pedido",
    titulo: "Entra por donde el cliente quiera",
    texto: "El preventista lo toma en el celular (aun sin señal), el comercio lo hace en tu portal web o lo manda por WhatsApp y el bot lo carga solo.",
  },
  {
    icono: Package,
    paso: "Depósito",
    titulo: "Se arma sin errores",
    texto: "Stock reservado al confirmar, hoja de carga por camión, lector de código de barras y aviso de lo que está por vencer.",
  },
  {
    icono: Truck,
    paso: "Reparto",
    titulo: "Sale y vuelve rendido",
    texto: "Hoja de ruta por zona, cobros y cheques en la calle, envases que devuelve cada comercio y rendición del camión contra lo esperado.",
  },
  {
    icono: Receipt,
    paso: "Factura",
    titulo: "Factura ARCA en un clic",
    texto: "A, B o C según el cliente, con CAE y QR. De a uno o todos los pedidos del día juntos. Notas de crédito y libro IVA para el contador.",
  },
  {
    icono: Banknote,
    paso: "Cobro",
    titulo: "La plata, conciliada",
    texto: "Cuenta corriente al día, cartera de cheques con vencimientos y el extracto del banco que se concilia solo con cada comercio.",
  },
  {
    icono: TrendingUp,
    paso: "Números",
    titulo: "Sabés cuánto ganaste",
    texto: "Caja diaria con arqueo, gastos y la rentabilidad real por artículo, vendedor, zona y comercio.",
  },
];

/** Los cuellos de botella de toda distribuidora y cómo los resuelve. */
const PROBLEMAS = [
  {
    problema: "Pedidos por WhatsApp, audios y papelitos",
    solucion: "Un solo lugar para todos los pedidos. El bot de WhatsApp y la IA arman el carrito con tu catálogo, tus precios y tu stock; vos solo revisás.",
  },
  {
    problema: "Precios desactualizados con cada aumento",
    solucion: "Importás la lista del proveedor, ves cómo queda cada precio antes de aplicarlo y, si te equivocaste, lo deshacés. Promos por cantidad que se aplican solas.",
  },
  {
    problema: "El stock del sistema no coincide con el depósito",
    solucion: "Conteo de inventario guiado (también con lector), bajas con motivo y en pesos, y aviso de vencimientos antes de que se pierda la mercadería.",
  },
  {
    problema: "Cobranza lenta y cheques en una caja de zapatos",
    solucion: "Cartera de cheques con fechas de depósito, endosos a proveedores, rechazos que se vuelven a cargar al comercio y transferencias conciliadas con el banco.",
  },
  {
    problema: "El camión vuelve y nadie sabe si la plata cierra",
    solucion: "Cada camión rinde contra lo que tenía que cobrar, y la caja suma sola el efectivo del día para que el cierre sea contar y confirmar.",
  },
  {
    problema: "Se vende mucho, pero no se sabe si se gana",
    solucion: "Cada venta guarda su costo. Ves el margen por artículo, vendedor, zona y cliente, y el resultado del mes después de gastos y mermas.",
  },
];

const MODULOS = [
  {
    grupo: "Ventas",
    icono: ShoppingCart,
    items: ["Preventa en el celular, funciona sin señal", "Pedido rápido con F2 y buscador Ctrl K", "Promociones, escalas y bonificación por comercio", "Aumentos masivos con vista previa y deshacer", "Presupuestos que se pasan a pedido", "Pedidos de WhatsApp con IA"],
  },
  {
    grupo: "Finanzas",
    icono: Landmark,
    items: ["Cuentas corrientes con límite de crédito", "Recibos y estados de cuenta en PDF por WhatsApp", "Cheques y eCheqs: depositar, endosar, rechazos", "Conciliación del extracto bancario", "Cobros con tu Mercado Pago", "Deudas y cheques rechazados del comercio según el BCRA", "Facturación electrónica ARCA y libro IVA"],
  },
  {
    grupo: "Logística",
    icono: Truck,
    items: ["Camiones y hoja de carga consolidada", "Hoja de ruta por zona, con el recorrido ordenado", "Cobros y cheques en la calle", "Envases retornables por comercio", "Rendición del reparto"],
  },
  {
    grupo: "Depósito y compras",
    icono: Package,
    items: ["Stock con mínimo y alertas", "Varios depósitos y traspasos", "Vencimientos por lote", "Conteo de inventario y mermas", "Código de barras", "Compras, proveedores y cuenta con cada uno"],
  },
  {
    grupo: "Gestión",
    icono: TrendingUp,
    items: ["Caja diaria con arqueo por billete", "Gastos fijos y cuánto vender para cubrirlos", "Costos en dólares con la cotización del día", "Comisiones de vendedores", "Rentabilidad por artículo, vendedor, zona y cliente", "Sugerencias de compra con IA", "Usuarios por rol y registro de cambios"],
  },
  {
    grupo: "Tu tienda online",
    icono: Globe,
    items: ["Portal mayorista con tu marca y colores", "Cada comercio ve su lista de precios", "Promos y ahorro en el carrito", "Pedidos las 24 horas", "Repetir pedidos anteriores"],
  },
];

const PANTALLAS = [
  { id: "pedido", titulo: "Tomar pedido", texto: "Catálogo con promos, precio final y el aviso de cuánto le falta al cliente para la siguiente escala." },
  { id: "banco", titulo: "Banco", texto: "Subís el extracto y el sistema te dice de qué comercio es cada transferencia." },
  { id: "stock", titulo: "Control de stock", texto: "Lo vencido y lo que vence esta semana, con su valor y la promo para liquidarlo." },
  { id: "caja", titulo: "Caja del día", texto: "El efectivo que entró y salió, solo, y el arqueo al cerrar." },
  { id: "rentabilidad", titulo: "Rentabilidad", texto: "Ventas, costo, gastos y mermas: el resultado real del mes." },
];

const FAQS = [
  {
    q: "¿Tengo que instalar algo?",
    a: "No. Funciona en el navegador, en la computadora, la tablet o el celular. El preventista lo puede agregar a la pantalla de inicio del teléfono como si fuera una app, y sigue tomando pedidos aunque se quede sin señal: se envían solos cuando vuelve.",
  },
  {
    q: "Tengo todo en Excel, ¿se puede pasar?",
    a: "Sí. Los artículos con sus precios, costos, stock y códigos de barras se importan desde una planilla, y las listas de los proveedores también. Te acompañamos en la carga inicial.",
  },
  {
    q: "¿Qué necesito para facturar con ARCA?",
    a: "Tu CUIT con clave fiscal, un punto de venta para facturación electrónica por web services y delegar el servicio de facturación a MB Software. El sistema te guía paso a paso y lo probamos primero en el entorno de pruebas de ARCA.",
  },
  {
    q: "¿Es difícil de aprender?",
    a: "Cada pantalla tiene un “Paso a paso” que explica qué hacer y en qué orden. Con el módulo de IA, además, le preguntás a un asistente dentro del sistema. Al empezar, una lista te guía con lo que falta cargar.",
  },
  {
    q: "¿Cómo funciona el bot de WhatsApp?",
    a: "Tus clientes le escriben al número de la distribuidora y el bot les muestra el catálogo con su lista de precios, arma el pedido y lo deja cargado en el sistema. Si es alguien que no está dado de alta, el pedido queda para que lo revises antes de confirmarlo. Necesita una cuenta de WhatsApp Business.",
  },
  {
    q: "¿Mis datos están separados de los de otras distribuidoras?",
    a: "Sí. Cada distribuidora tiene su propio entorno, sus usuarios y sus datos. Cada persona ve solo lo que corresponde a su rol (administración, preventista, depósito o repartidor) y los cambios importantes quedan registrados con quién los hizo.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "Depende del plan y de la cantidad de usuarios. Pedí una demostración: te mostramos el sistema con tus propios ejemplos y te pasamos una propuesta sin compromiso.",
  },
];

function Seccion({ id, tono = "claro", className = "", children }) {
  return (
    <section id={id} className={`${tono === "oscuro" ? "bg-[#16191D] text-white" : tono === "papel" ? "bg-[#EDEDEA]" : "bg-white"} ${className}`}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">{children}</div>
    </section>
  );
}

function Rotulo({ children, claro }) {
  return <p className={`text-xs font-semibold uppercase tracking-[0.14em] ${claro ? "text-orange-400" : "text-orange-700"}`}>{children}</p>;
}

export default function LandingPage() {
  const [menu, setMenu] = useState(false);
  const [pantalla, setPantalla] = useState("pedido");
  const [faq, setFaq] = useState(0);
  const [form, setForm] = useState({ nombre: "", empresa: "", telefono: "", interes: "Ver el sistema completo", mensaje: "" });
  const [enviado, setEnviado] = useState(false);

  useEffect(() => {
    const anterior = document.title;
    document.title = "GestorMayorista · Sistema para distribuidoras y mayoristas";
    return () => {
      document.title = anterior;
    };
  }, []);

  const enviar = (e) => {
    e.preventDefault();
    const texto = [
      "Hola Martín, quiero una demostración de GestorMayorista.",
      `• Nombre: ${form.nombre}`,
      `• Distribuidora: ${form.empresa}`,
      `• Teléfono: ${form.telefono}`,
      `• Me interesa: ${form.interes}`,
      form.mensaje ? `• Consulta: ${form.mensaje}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    setEnviado(true);
    window.open(wa(texto), "_blank", "noopener");
  };

  const actual = PANTALLAS.find((p) => p.id === pantalla);
  const enlaces = [
    ["#recorrido", "Cómo funciona"],
    ["#modulos", "Qué incluye"],
    ["#planes", "Planes"],
    ["#preguntas", "Preguntas"],
  ];

  return (
    <div className="tema-df min-h-screen bg-white">
      {/* Barra superior */}
      <header className="sticky top-0 z-40 bg-[#16191D] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-6">
          <a href="#inicio" aria-label="GestorMayorista, inicio">
            <MarcaLogo />
          </a>
          <nav className="hidden md:flex items-center gap-5 text-sm text-white/80">
            {enlaces.map(([h, t]) => (
              <a key={h} href={h} className="hover:text-white">
                {t}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login" className="hidden sm:inline-flex h-9 items-center px-3 text-sm text-white/90 hover:text-white border border-white/25 rounded">
              Ingresar
            </Link>
            <a href="#demo" className="inline-flex h-9 items-center px-3 text-sm font-semibold bg-[#F97316] hover:bg-orange-600 text-[#16191D] rounded">
              Pedir demo
            </a>
            <button type="button" className="md:hidden p-2 -mr-2 cursor-pointer" aria-label={menu ? "Cerrar menú" : "Abrir menú"} onClick={() => setMenu((m) => !m)}>
              {menu ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        {menu && (
          <nav className="md:hidden border-t border-white/10 px-4 py-2 flex flex-col text-sm">
            {enlaces.map(([h, t]) => (
              <a key={h} href={h} className="py-2.5 text-white/90" onClick={() => setMenu(false)}>
                {t}
              </a>
            ))}
            <Link to="/login" className="py-2.5 text-white/90">
              Ingresar al sistema
            </Link>
          </nav>
        )}
      </header>

      {/* Portada */}
      <section id="inicio" className="bg-[#16191D] text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-14 sm:pt-20 pb-10 grid lg:grid-cols-[1fr_1.15fr] gap-10 items-center">
          <div>
            <Rotulo claro>Para distribuidoras y mayoristas</Rotulo>
            <h1 className="mt-3 text-4xl sm:text-5xl font-bold leading-[1.05]">Del pedido al cobro, en un solo sistema.</h1>
            <p className="mt-5 text-base sm:text-lg text-white/75 max-w-xl">
              Preventa, depósito, reparto, facturación ARCA, cheques, banco y rentabilidad. Pensado para que el pedido fluya sin planillas, sin
              llamados y sin cargar dos veces lo mismo.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#demo" className="inline-flex h-12 items-center gap-2 px-5 font-semibold bg-[#F97316] hover:bg-orange-600 text-[#16191D] rounded">
                Pedir una demo <ArrowRight size={18} />
              </a>
              <a href={wa(MENSAJE_DEMO)} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center gap-2 px-5 border border-white/30 hover:bg-white/10 rounded">
                <MessageCircle size={18} /> Escribir por WhatsApp
              </a>
            </div>
            <ul className="mt-8 grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm text-white/80">
              {["Funciona en el celular, aun sin señal", "Factura electrónica ARCA", "Pedidos por WhatsApp con IA", "Tu propia tienda mayorista online"].map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <Check size={16} className="text-orange-400 mt-0.5 shrink-0" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative">
            <img
              src="/landing/pedido.webp"
              alt="Pantalla de toma de pedidos de GestorMayorista con promociones en el carrito"
              width="1200"
              height="750"
              className="w-full border border-white/15 rounded shadow-2xl"
            />
            <img
              src="/landing/reparto-movil.webp"
              alt="Hoja de ruta del repartidor en el celular"
              width="390"
              height="844"
              loading="lazy"
              className="hidden sm:block absolute -bottom-8 -left-8 w-36 border-4 border-[#16191D] rounded-lg shadow-2xl"
            />
          </div>
        </div>
        <p className="max-w-6xl mx-auto px-4 sm:px-6 pb-6 text-[11px] text-white/45 text-right">Pantallas reales del sistema con datos de ejemplo.</p>
      </section>

      {/* Recorrido */}
      <Seccion id="recorrido" tono="papel">
        <Rotulo>Cómo funciona</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-slate-900 max-w-3xl">Un pedido, seis pasos, ninguna planilla en el medio</h2>
        <p className="mt-3 text-slate-600 max-w-2xl">
          Cada paso toma lo que dejó el anterior: lo que vende el preventista ya está en el depósito, lo que entrega el camión ya está en la cuenta del
          cliente, y lo que cobra ya está en la caja.
        </p>
        <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-300 border border-slate-300">
          {RECORRIDO.map((r, i) => (
            <li key={r.paso} className="bg-white p-5">
              <div className="flex items-center gap-3">
                <span className="cifra text-xs font-semibold text-orange-700">0{i + 1}</span>
                <r.icono size={20} className="text-indigo-600" />
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{r.paso}</span>
              </div>
              <h3 className="mt-3 text-lg font-semibold text-slate-900">{r.titulo}</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{r.texto}</p>
            </li>
          ))}
        </ol>
      </Seccion>

      {/* Problemas */}
      <Seccion id="problemas">
        <Rotulo>Lo que se termina</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-slate-900 max-w-3xl">Los seis dolores de cabeza de toda distribuidora</h2>
        <div className="mt-10 grid md:grid-cols-2 gap-x-10 gap-y-8">
          {PROBLEMAS.map((p) => (
            <div key={p.problema} className="border-l-4 border-orange-500 pl-4">
              <p className="text-slate-500 line-through decoration-slate-400">{p.problema}</p>
              <p className="mt-1.5 text-slate-900 leading-relaxed">{p.solucion}</p>
            </div>
          ))}
        </div>
      </Seccion>

      {/* Pantallas */}
      <Seccion id="pantallas" tono="oscuro">
        <Rotulo claro>Así se ve</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold">Claro para el que lo usa todos los días</h2>
        <div className="mt-8 flex flex-wrap gap-2" role="tablist">
          {PANTALLAS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={pantalla === p.id}
              onClick={() => setPantalla(p.id)}
              className={`px-3 h-9 text-sm rounded border cursor-pointer ${pantalla === p.id ? "bg-white text-[#16191D] border-white font-semibold" : "border-white/25 text-white/80 hover:bg-white/10"}`}
            >
              {p.titulo}
            </button>
          ))}
        </div>
        <p className="mt-4 text-white/75">{actual.texto}</p>
        <img
          key={actual.id}
          src={`/landing/${actual.id}.webp`}
          alt={`Pantalla ${actual.titulo} de GestorMayorista`}
          width="1200"
          height="750"
          loading="lazy"
          className="mt-5 w-full border border-white/15 rounded"
        />
        <p className="mt-2 text-[11px] text-white/45">Datos de ejemplo.</p>
      </Seccion>

      {/* Módulos */}
      <Seccion id="modulos" tono="papel">
        <Rotulo>Qué incluye</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-slate-900">Todo lo que una distribuidora necesita</h2>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {MODULOS.map((m) => (
            <div key={m.grupo} className="bg-white border border-slate-300 p-5">
              <div className="flex items-center gap-2.5">
                <m.icono size={20} className="text-indigo-600" />
                <h3 className="font-semibold text-slate-900">{m.grupo}</h3>
              </div>
              <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                {m.items.map((it) => (
                  <li key={it} className="flex items-start gap-2">
                    <Check size={15} className="text-orange-600 mt-0.5 shrink-0" /> {it}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8 grid sm:grid-cols-3 gap-4 text-sm">
          {[
            [WifiOff, "Sin señal no se frena", "La preventa guarda los pedidos en el teléfono y los manda cuando vuelve la conexión."],
            [ShieldCheck, "Cada uno ve lo suyo", "Permisos por rol y registro de quién hizo cada cambio importante."],
            [Smartphone, "Celular, tablet o PC", "Sin instalar nada. Se agrega a la pantalla de inicio como una app."],
          ].map(([Icono, t, d]) => (
            <div key={t} className="flex gap-3">
              <Icono size={20} className="text-slate-900 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900">{t}</p>
                <p className="text-slate-600">{d}</p>
              </div>
            </div>
          ))}
        </div>
      </Seccion>

      {/* Planes */}
      <Seccion id="planes">
        <Rotulo>Planes</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-slate-900">Empezá con lo que necesitás</h2>
        <div className="mt-10 grid lg:grid-cols-3 gap-4 items-stretch">
          <div className="border border-slate-300 p-6 flex flex-col">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Plan Core</p>
            <h3 className="mt-1 text-xl font-semibold text-slate-900">La operación completa</h3>
            <p className="mt-2 text-sm text-slate-600">Para la distribuidora que vende con preventistas y reparte con sus camiones.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-slate-700 flex-1">
              {["Preventa, pedidos y promociones", "Depósito, compras y vencimientos", "Reparto, envases y rendición", "Cuentas corrientes, cheques y banco", "Facturación ARCA", "Caja, gastos y rentabilidad"].map((t) => (
                <li key={t} className="flex gap-2">
                  <Check size={15} className="text-orange-600 mt-0.5 shrink-0" /> {t}
                </li>
              ))}
            </ul>
            <a href="#demo" onClick={() => setForm((f) => ({ ...f, interes: "Plan Core" }))} className="mt-6 inline-flex h-11 justify-center items-center border border-slate-900 text-slate-900 font-semibold rounded hover:bg-slate-100">
              Consultar
            </a>
          </div>
          <div className="border-2 border-indigo-600 p-6 flex flex-col relative">
            <span className="absolute -top-3 left-6 bg-indigo-600 text-white text-[11px] font-semibold uppercase tracking-[0.12em] px-2 py-0.5">Recomendado</span>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-indigo-700">Plan Full</p>
            <h3 className="mt-1 text-xl font-semibold text-slate-900">Operación + tienda online</h3>
            <p className="mt-2 text-sm text-slate-600">Todo el Plan Core, más tu portal mayorista para que los comercios pidan solos.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-slate-700 flex-1">
              {["Todo lo del Plan Core", "Portal web con tu nombre y tus colores", "Cada comercio con su lista de precios", "Promos y ahorro visibles en el carrito", "Pedidos las 24 horas"].map((t) => (
                <li key={t} className="flex gap-2">
                  <Check size={15} className="text-indigo-600 mt-0.5 shrink-0" /> {t}
                </li>
              ))}
            </ul>
            <a href="#demo" onClick={() => setForm((f) => ({ ...f, interes: "Plan Full" }))} className="mt-6 inline-flex h-11 justify-center items-center bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded">
              Pedir demo del Plan Full
            </a>
          </div>
          <div className="border border-slate-300 bg-[#16191D] text-white p-6 flex flex-col">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-orange-400 flex items-center gap-1.5">
              <Bot size={14} /> Módulo de IA
            </p>
            <h3 className="mt-1 text-xl font-semibold">WhatsApp e inteligencia</h3>
            <p className="mt-2 text-sm text-white/70">Se suma a cualquiera de los dos planes.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-white/85 flex-1">
              {["Bot de WhatsApp que toma pedidos", "Pegás el mensaje del cliente y arma el carrito", "Sugerencias de compra según lo que se vende", "Avisos de clientes que dejaron de comprar"].map((t) => (
                <li key={t} className="flex gap-2">
                  <Check size={15} className="text-orange-400 mt-0.5 shrink-0" /> {t}
                </li>
              ))}
            </ul>
            <a href="#demo" onClick={() => setForm((f) => ({ ...f, interes: "Módulo de IA y WhatsApp" }))} className="mt-6 inline-flex h-11 justify-center items-center border border-white/40 font-semibold rounded hover:bg-white/10">
              Consultar
            </a>
          </div>
        </div>
        <div className="mt-8 border border-slate-300 bg-[#EDEDEA] p-5 grid sm:grid-cols-3 gap-4 text-sm">
          {[
            [ClipboardList, "Puesta en marcha", "Cargamos con vos los artículos, clientes y usuarios desde tus planillas."],
            [FileCheck2, "ARCA configurado", "Te guiamos con el punto de venta y la delegación, y lo probamos antes de facturar de verdad."],
            [MessageCircle, "Soporte directo", "Hablás con quien hace el sistema, por WhatsApp."],
          ].map(([Icono, t, d]) => (
            <div key={t} className="flex gap-3">
              <Icono size={20} className="text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900">{t}</p>
                <p className="text-slate-600">{d}</p>
              </div>
            </div>
          ))}
        </div>
      </Seccion>

      {/* Preguntas */}
      <Seccion id="preguntas" tono="papel">
        <Rotulo>Preguntas frecuentes</Rotulo>
        <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-slate-900">Lo que siempre nos preguntan</h2>
        <div className="mt-8 border border-slate-300 bg-white divide-y divide-slate-300">
          {FAQS.map((f, i) => (
            <div key={f.q}>
              <button
                type="button"
                className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left font-semibold text-slate-900 cursor-pointer"
                aria-expanded={faq === i}
                onClick={() => setFaq(faq === i ? -1 : i)}
              >
                {f.q}
                <ChevronDown size={18} className={`shrink-0 transition-transform ${faq === i ? "rotate-180" : ""}`} />
              </button>
              {faq === i && <p className="px-5 pb-5 -mt-1 text-slate-700 leading-relaxed">{f.a}</p>}
            </div>
          ))}
        </div>
      </Seccion>

      {/* Demo */}
      <Seccion id="demo" tono="oscuro">
        <div className="grid lg:grid-cols-2 gap-10">
          <div>
            <Rotulo claro>Demostración sin cargo</Rotulo>
            <h2 className="mt-2 text-3xl sm:text-4xl font-bold">Miralo funcionando con tus propios ejemplos</h2>
            <p className="mt-4 text-white/75">
              En una videollamada te mostramos el recorrido completo, desde que entra un pedido hasta que se cobra, con artículos y clientes parecidos a
              los tuyos. Después te pasamos una propuesta.
            </p>
            <div className="mt-6 space-y-3 text-sm">
              <a href={wa(MENSAJE_DEMO)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 text-white hover:text-orange-300">
                <MessageCircle size={18} className="text-orange-400" /> WhatsApp +54 9 11 7685-0348
              </a>
              <a href={`mailto:${EMAIL}?subject=${encodeURIComponent("Demo de GestorMayorista")}`} className="flex items-center gap-3 text-white hover:text-orange-300">
                <Mail size={18} className="text-orange-400" /> {EMAIL}
              </a>
            </div>
          </div>
          <form onSubmit={enviar} className="bg-white text-slate-900 border border-white/20 rounded p-5 sm:p-6 space-y-3">
            {[
              ["nombre", "Tu nombre", "text", "name"],
              ["empresa", "Distribuidora", "text", "organization"],
              ["telefono", "Teléfono", "tel", "tel"],
            ].map(([k, l, t, ac]) => (
              <label key={k} className="block">
                <span className="block text-xs font-semibold text-slate-600 mb-1">{l}</span>
                <input
                  required
                  type={t}
                  autoComplete={ac}
                  value={form[k]}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  className="w-full h-11 px-3 border border-slate-300 rounded focus:outline-none focus:border-slate-900"
                />
              </label>
            ))}
            <label className="block">
              <span className="block text-xs font-semibold text-slate-600 mb-1">Qué te interesa</span>
              <select value={form.interes} onChange={(e) => setForm({ ...form, interes: e.target.value })} className="w-full h-11 px-3 border border-slate-300 rounded bg-white">
                {["Ver el sistema completo", "Plan Core", "Plan Full", "Módulo de IA y WhatsApp", "Facturación ARCA", "Cheques, banco y caja"].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-600 mb-1">Algo que quieras contarnos (opcional)</span>
              <textarea
                rows={3}
                value={form.mensaje}
                onChange={(e) => setForm({ ...form, mensaje: e.target.value })}
                placeholder="Ej.: somos 4 preventistas y 2 camiones, facturamos a mano…"
                className="w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-slate-900"
              />
            </label>
            <button type="submit" className="w-full h-12 inline-flex justify-center items-center gap-2 bg-[#F97316] hover:bg-orange-600 text-[#16191D] font-semibold rounded cursor-pointer">
              <MessageCircle size={18} /> Enviar por WhatsApp
            </button>
            <p className="text-xs text-slate-500" aria-live="polite">
              {enviado ? "Se abrió WhatsApp con tu mensaje listo: solo falta tocar Enviar." : "Se abre WhatsApp con el mensaje armado. No guardamos tus datos en esta página."}
            </p>
          </form>
        </div>
      </Seccion>

      {/* Pie */}
      <footer className="bg-[#0E1013] text-white/70 text-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <MarcaLogo />
          <span>Un producto de MB Software</span>
          <div className="ml-auto flex flex-wrap gap-x-5 gap-y-2">
            <a href="https://mbsoftware.com.ar" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-white">
              mbsoftware.com.ar <ExternalLink size={12} />
            </a>
            <a href="https://www.instagram.com/mb_software_/" target="_blank" rel="noopener noreferrer" className="hover:text-white">
              Instagram
            </a>
            <Link to="/terminos" className="hover:text-white">
              Términos
            </Link>
            <Link to="/privacidad" className="hover:text-white">
              Privacidad
            </Link>
            <Link to="/login" className="hover:text-white">
              Ingresar al sistema
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
