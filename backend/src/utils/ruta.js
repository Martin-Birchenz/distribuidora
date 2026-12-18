/**
 * Orden de paradas sin servicios pagos: distancia en línea recta (haversine),
 * vecino más cercano y después mejora 2-opt. No conoce calles ni contramanos:
 * es una muy buena aproximación para ordenar el recorrido, no un GPS.
 */

const R = 6371; // radio de la Tierra en km
const rad = (g) => (g * Math.PI) / 180;

/** Distancia en km entre dos puntos {lat, lng}. */
function distancia(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Largo del recorrido (desde la base, si hay, pasando por las paradas en orden). */
function largo(base, paradas) {
  let km = 0;
  let previo = base;
  for (const p of paradas) {
    if (previo) km += distancia(previo, p);
    previo = p;
  }
  return km;
}

/**
 * Ordena paradas con coordenadas. Devuelve las mismas paradas en el orden sugerido.
 * @param {{lat,lng}|null} base punto de salida (el depósito)
 * @param {Array<{id, lat, lng}>} paradas
 */
function ordenar(base, paradas) {
  if (paradas.length <= 1) return [...paradas];
  // 1) Vecino más cercano desde la base (o desde la parada más alejada del centro si no hay base)
  const pendientes = [...paradas];
  const ruta = [];
  let actual = base;
  if (!actual) {
    const centro = { lat: pendientes.reduce((a, p) => a + p.lat, 0) / pendientes.length, lng: pendientes.reduce((a, p) => a + p.lng, 0) / pendientes.length };
    pendientes.sort((a, b) => distancia(centro, b) - distancia(centro, a));
    actual = pendientes.shift();
    ruta.push(actual);
  }
  while (pendientes.length) {
    let mejor = 0;
    for (let i = 1; i < pendientes.length; i++) if (distancia(actual, pendientes[i]) < distancia(actual, pendientes[mejor])) mejor = i;
    actual = pendientes.splice(mejor, 1)[0];
    ruta.push(actual);
  }
  // 2) 2-opt: da vuelta tramos mientras acorte el recorrido
  let mejoro = true;
  let vueltas = 0;
  while (mejoro && vueltas++ < 50) {
    mejoro = false;
    for (let i = 0; i < ruta.length - 1; i++) {
      for (let k = i + 1; k < ruta.length; k++) {
        const antes = largo(base, ruta);
        const prueba = [...ruta.slice(0, i), ...ruta.slice(i, k + 1).reverse(), ...ruta.slice(k + 1)];
        if (largo(base, prueba) < antes - 1e-9) {
          ruta.splice(0, ruta.length, ...prueba);
          mejoro = true;
        }
      }
    }
  }
  return ruta;
}

/** Enlace de Google Maps con el recorrido (gratis, sin clave). Máximo 9 paradas intermedias. */
function enlaceMaps(base, paradas) {
  const conCoord = paradas.filter((p) => p.lat != null && p.lng != null);
  if (!conCoord.length) return null;
  const punto = (p) => `${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`;
  const tramo = conCoord.slice(0, 10);
  const destino = tramo[tramo.length - 1];
  const intermedias = tramo.slice(0, -1);
  const params = new URLSearchParams({ api: "1", destination: punto(destino), travelmode: "driving" });
  if (base) params.set("origin", punto(base));
  if (intermedias.length) params.set("waypoints", intermedias.map(punto).join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

module.exports = { distancia, largo, ordenar, enlaceMaps };
