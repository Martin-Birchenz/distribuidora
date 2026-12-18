import api from "../config/api";

/**
 * Manda a la papelera un artículo, comercio o proveedor (migración 020) y ofrece deshacer.
 * Devuelve true si se eliminó.
 */
export async function eliminarConDeshacer({ ruta, nombre, toast, alDeshacer }) {
  if (!window.confirm(`¿Eliminar «${nombre}»? Queda en la papelera y lo podés restaurar.`)) return false;
  try {
    const { data } = await api.delete(ruta);
    const papeleraId = data.data?.papelera_id;
    toast.success(
      `«${nombre}» quedó en la papelera`,
      10000,
      papeleraId
        ? {
            label: "Deshacer",
            onClick: () =>
              api
                .post(`/internal/papelera/${papeleraId}/restaurar`)
                .then(() => {
                  toast.success(`«${nombre}» restaurado`);
                  alDeshacer?.();
                })
                .catch((e) => toast.fromError(e)),
          }
        : undefined,
    );
    return true;
  } catch (err) {
    toast.fromError(err, "No se pudo eliminar");
    return false;
  }
}
