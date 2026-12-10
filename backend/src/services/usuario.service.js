const bcrypt = require("bcryptjs");
const { z } = require("zod");
const pool = require("../config/db");

const ROLES_GESTIONABLES = ["ADMIN", "DEPOSITO", "PREVENTISTA", "REPARTIDOR"];

const crearUsuarioSchema = z.object({
  full_name: z.string().trim().min(2, "Indicá el nombre").max(120),
  email: z.string().trim().toLowerCase().email("Email inválido").max(150),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres")
    .max(72),
  role: z.enum(ROLES_GESTIONABLES, { error: "Rol inválido" }),
  phone: z.string().trim().max(30).optional().nullable(),
});

const actualizarUsuarioSchema = z
  .object({
    full_name: z.string().trim().min(2).max(120).optional(),
    role: z.enum(ROLES_GESTIONABLES, { error: "Rol inválido" }).optional(),
    phone: z.string().trim().max(30).optional().nullable(),
    is_active: z.boolean().optional(),
    password: z
      .string()
      .min(8, "La contraseña debe tener al menos 8 caracteres")
      .max(72)
      .optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "No hay cambios para guardar");

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Roles que admite la columna users.role (REPARTIDOR llega con migrations/001)
let rolesEnBaseCache = null;
async function rolesSoportadosPorLaBase() {
  if (rolesEnBaseCache) return rolesEnBaseCache;
  try {
    const [rows] = await pool.query(`SHOW COLUMNS FROM users LIKE 'role'`);
    const tipo = rows[0]?.Type || "";
    const valores = [...tipo.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    rolesEnBaseCache = valores.length ? valores : ["ADMIN", "DEPOSITO", "PREVENTISTA"];
  } catch {
    rolesEnBaseCache = ["ADMIN", "DEPOSITO", "PREVENTISTA"];
  }
  return rolesEnBaseCache;
}

const COLUMNAS = `id, full_name, email, role, phone, is_active, created_at`;

class UsuarioService {
  async rolesDisponibles() {
    const enBase = await rolesSoportadosPorLaBase();
    return ROLES_GESTIONABLES.filter((r) => enBase.includes(r));
  }

  async listar(distribuidoraId) {
    const [[usuarios], [[plan]], roles] = await Promise.all([
      pool.query(
        `SELECT ${COLUMNAS} FROM users
         WHERE distribuidora_id = ? AND deleted_at IS NULL
         ORDER BY is_active DESC, role ASC, full_name ASC`,
        [distribuidoraId],
      ),
      pool.query(
        `SELECT plan_type, max_preventistas FROM distribuidoras WHERE id = ? LIMIT 1`,
        [distribuidoraId],
      ),
      this.rolesDisponibles(),
    ]);

    const preventistasActivos = usuarios.filter(
      (u) => u.role === "PREVENTISTA" && u.is_active,
    ).length;

    return {
      usuarios: usuarios.map((u) => ({ ...u, is_active: Boolean(u.is_active) })),
      plan: {
        plan_type: plan?.plan_type,
        max_preventistas: Number(plan?.max_preventistas || 0),
        preventistas_activos: preventistasActivos,
      },
      roles_disponibles: roles,
    };
  }

  /** Bloquea la distribuidora y verifica el cupo de preventistas del plan. */
  async verificarCupoPreventistas(connection, distribuidoraId, excluirUsuarioId = null) {
    const [[dist]] = await connection.query(
      `SELECT max_preventistas FROM distribuidoras WHERE id = ? FOR UPDATE`,
      [distribuidoraId],
    );
    const [[{ activos }]] = await connection.query(
      `SELECT COUNT(*) AS activos FROM users
       WHERE distribuidora_id = ? AND role = 'PREVENTISTA' AND is_active = 1
         AND deleted_at IS NULL AND id <> ?`,
      [distribuidoraId, excluirUsuarioId || 0],
    );
    const maximo = Number(dist?.max_preventistas || 0);
    if (Number(activos) >= maximo) {
      throw httpError(
        402,
        `Tu plan incluye ${maximo} preventistas activos y ya están todos en uso. Desactivá uno o pedí ampliar el plan.`,
      );
    }
  }

  async validarRol(role) {
    const roles = await this.rolesDisponibles();
    if (!roles.includes(role)) {
      throw httpError(
        400,
        role === "REPARTIDOR"
          ? "El rol Repartidor todavía no está habilitado en la base de datos (falta aplicar la migración 001)."
          : "Rol inválido",
      );
    }
  }

  async crear(distribuidoraId, payload) {
    const data = crearUsuarioSchema.parse(payload);
    await this.validarRol(data.role);

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      if (data.role === "PREVENTISTA") {
        await this.verificarCupoPreventistas(connection, distribuidoraId);
      }

      const [existe] = await connection.query(
        `SELECT id FROM users WHERE email = ? LIMIT 1`,
        [data.email],
      );
      if (existe.length > 0) {
        throw httpError(409, "Ya existe un usuario con ese email");
      }

      const passwordHash = await bcrypt.hash(data.password, 10);
      const [res] = await connection.query(
        `INSERT INTO users (distribuidora_id, full_name, email, password_hash, role, phone)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          data.full_name,
          data.email,
          passwordHash,
          data.role,
          data.phone || null,
        ],
      );

      await connection.commit();
      return {
        id: res.insertId,
        full_name: data.full_name,
        email: data.email,
        role: data.role,
        phone: data.phone || null,
        is_active: true,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async actualizar(distribuidoraId, usuarioId, payload, actorId) {
    const data = actualizarUsuarioSchema.parse(payload);
    if (data.role) await this.validarRol(data.role);

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, role, is_active FROM users
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [usuarioId, distribuidoraId],
      );
      if (rows.length === 0) throw httpError(404, "Usuario no encontrado");
      const actual = rows[0];

      const rolFinal = data.role ?? actual.role;
      const activoFinal = data.is_active ?? Boolean(actual.is_active);

      if (usuarioId === actorId && (!activoFinal || rolFinal !== actual.role)) {
        throw httpError(
          400,
          "No podés desactivarte ni cambiar tu propio rol. Pedíselo a otro administrador.",
        );
      }

      // Debe quedar al menos un administrador activo
      if (actual.role === "ADMIN" && actual.is_active && (rolFinal !== "ADMIN" || !activoFinal)) {
        const [[{ admins }]] = await connection.query(
          `SELECT COUNT(*) AS admins FROM users
           WHERE distribuidora_id = ? AND role = 'ADMIN' AND is_active = 1
             AND deleted_at IS NULL AND id <> ?`,
          [distribuidoraId, usuarioId],
        );
        if (Number(admins) === 0) {
          throw httpError(400, "La distribuidora debe tener al menos un administrador activo");
        }
      }

      const pasaAPreventistaActivo =
        rolFinal === "PREVENTISTA" &&
        activoFinal &&
        !(actual.role === "PREVENTISTA" && actual.is_active);
      if (pasaAPreventistaActivo) {
        await this.verificarCupoPreventistas(connection, distribuidoraId, usuarioId);
      }

      const sets = [];
      const values = [];
      const set = (col, val) => {
        sets.push(`${col} = ?`);
        values.push(val);
      };
      if (data.full_name !== undefined) set("full_name", data.full_name);
      if (data.phone !== undefined) set("phone", data.phone || null);
      if (data.role !== undefined) set("role", data.role);
      if (data.is_active !== undefined) set("is_active", data.is_active ? 1 : 0);
      if (data.password !== undefined) {
        set("password_hash", await bcrypt.hash(data.password, 10));
      }

      values.push(usuarioId, distribuidoraId);
      await connection.query(
        `UPDATE users SET ${sets.join(", ")} WHERE id = ? AND distribuidora_id = ?`,
        values,
      );

      const [[actualizado]] = await connection.query(
        `SELECT ${COLUMNAS} FROM users WHERE id = ? AND distribuidora_id = ?`,
        [usuarioId, distribuidoraId],
      );
      await connection.commit();
      return {
        ...actualizado,
        is_active: Boolean(actualizado?.is_active),
        cambios: Object.keys(data).map((k) => (k === "password" ? "contraseña" : k)),
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new UsuarioService();
module.exports.ROLES_GESTIONABLES = ROLES_GESTIONABLES;
