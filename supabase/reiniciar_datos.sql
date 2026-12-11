-- ==========================================================
-- REINICIAR DATOS: deja la app lista para usarse desde cero.
--
--   SE BORRA (sin forma de recuperarlo):
--     * Todos los movimientos (entradas, salidas y cobros de choferes). Los folios vuelven a MOV-000001.
--     * Pedidos, pagos de pedidos, historial de pedidos y clientes.
--     * Todo el personal y sus accesos (admins, choferes y otros superadmins),
--       EXCEPTO la cuenta de superadmin "gis".
--     * Las categorías creadas durante las pruebas (se recrea el catálogo inicial).
--     * La tabla de respaldo transacciones_migradas (datos de prueba antiguos).
--
--   SE CONSERVA:
--     * La cuenta de superadmin "gis" (mismo usuario y mismo código de acceso).
--     * Las cuentas Plaza, San Mateo e Ingresos chofer.
--     * La estructura, reglas y permisos de la base de datos.
--
-- Cómo usarlo: Supabase → SQL Editor → pegar todo → Run.
-- Todo corre en una sola transacción: si algo falla, no se borra nada.
-- Si no encuentra la cuenta "gis" activa, se detiene sin borrar nada.
-- ==========================================================

BEGIN;

-- ── 0. Seguridad: la cuenta que se conserva debe existir ──
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM usuarios
     WHERE alias = 'gis' AND rol = 'superadmin' AND activo AND auth_user_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'No se encontró la cuenta superadmin "gis" activa. No se borró nada.';
  END IF;
END $$;

-- ── 1. Respaldo antiguo de pruebas ────────────────────────
-- Va primero: sus filas apuntan a usuarios y no dejarían borrar al personal.
DROP TABLE IF EXISTS transacciones_migradas;

-- ── 2. Movimientos, pedidos y clientes ────────────────────
-- TRUNCATE no dispara los triggers de protección y RESTART IDENTITY reinicia los folios.
TRUNCATE TABLE pagos_pedido, pedido_eventos, movimientos, pedidos, clientes RESTART IDENTITY;

-- ── 3. Personal: solo queda "gis" ─────────────────────────
-- Borrar el acceso en Supabase Auth también borra su perfil en usuarios (ON DELETE CASCADE).
DELETE FROM auth.users
 WHERE id <> (SELECT auth_user_id FROM usuarios WHERE alias = 'gis');

-- Perfiles que no tenían acceso (pruebas antiguas).
DELETE FROM usuarios WHERE alias IS DISTINCT FROM 'gis';

-- "gis" ya no fue creada por nadie que exista.
UPDATE usuarios SET creado_por = NULL WHERE alias = 'gis';

-- ── 4. Categorías: catálogo inicial limpio ────────────────
DELETE FROM categorias;

INSERT INTO categorias (sucursal_id, nombre, tipo)
SELECT s.id, c.nombre, c.tipo
FROM sucursales s
CROSS JOIN (VALUES
  ('Servicios de tintorería', 'entrada'),
  ('Otros ingresos', 'entrada'),
  ('Planta', 'salida'),
  ('Renta', 'salida'),
  ('Luz, agua e internet', 'salida'),
  ('Sueldos', 'salida'),
  ('Insumos', 'salida'),
  ('Transporte', 'salida'),
  ('Otros gastos', 'salida')
) AS c(nombre, tipo)
WHERE s.tipo = 'sucursal';

INSERT INTO categorias (sucursal_id, nombre, tipo)
SELECT s.id, c.nombre, c.tipo
FROM sucursales s
CROSS JOIN (VALUES
  ('Cobros de chofer', 'entrada'),
  ('Otros ingresos', 'entrada'),
  ('Gasolina', 'salida'),
  ('Casetas y estacionamiento', 'salida'),
  ('Mantenimiento del vehículo', 'salida'),
  ('Otros gastos', 'salida')
) AS c(nombre, tipo)
WHERE s.tipo = 'choferes';

COMMIT;

-- ── 5. Comprobación (debe quedar todo en 0, salvo usuarios = 1) ──
SELECT
  (SELECT count(*) FROM movimientos)   AS movimientos,
  (SELECT count(*) FROM pedidos)       AS pedidos,
  (SELECT count(*) FROM pagos_pedido)  AS pagos,
  (SELECT count(*) FROM clientes)      AS clientes,
  (SELECT count(*) FROM usuarios)      AS usuarios,
  (SELECT string_agg(alias || ' (' || rol || ')', ', ') FROM usuarios) AS quien_queda,
  (SELECT count(*) FROM auth.users)    AS accesos,
  (SELECT count(*) FROM categorias)    AS categorias,
  (SELECT string_agg(nombre, ', ' ORDER BY tipo DESC, nombre) FROM sucursales) AS cuentas;
