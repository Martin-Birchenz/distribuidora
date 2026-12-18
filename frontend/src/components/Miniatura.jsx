import { useState } from "react";

/** Foto chiquita del artículo (si tiene). Si la imagen no carga, no deja un hueco roto. */
export default function Miniatura({ src, tam = "w-10 h-10" }) {
  const [rota, setRota] = useState(false);
  if (!src || rota) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setRota(true)}
      className={`${tam} shrink-0 rounded border border-slate-200 bg-white object-cover`}
    />
  );
}
