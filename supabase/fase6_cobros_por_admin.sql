-- ==========================================================
-- Fase 6: admins registran cobros de choferes + cuenta "Ingresos chofer"
--   * La cuenta "Abono de choferes" pasa a llamarse "Ingresos chofer".
--   * Admins y superadmins pueden registrar un cobro a nombre de un chofer.
--     El cobro queda a nombre del chofer (creado_por) y se guarda quién lo
--     capturó (capturado_por). Cuando lo registra el propio chofer, ambos son él.
--   * registrar_cobro_chofer recibe un tercer parámetro opcional: p_chofer.
-- Requiere las fases 1 a 5. Idempotente.
-- ==========================================================

-- ── 1. Nombre de la cuenta ────────────────────────────────
UPDATE sucursales SET nombre = 'Ingresos chofer' WHERE tipo = 'choferes' AND nombre <> 'Ingresos chofer';

-- ── 2. Quién capturó el movimiento ────────────────────────
ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS capturado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL;

-- Los cobros anteriores los capturó el mismo chofer.
-- El trigger de protección impide tocar un cobro de chofer (solo permite anularlo);
-- se apaga solo para este relleno, igual que en la fase 5.
ALTER TABLE movimientos DISABLE TRIGGER movimientos_proteger;
UPDATE movimientos SET capturado_por = creado_por
 WHERE origen = 'chofer' AND capturado_por IS NULL AND creado_por IS NOT NULL;
ALTER TABLE movimientos ENABLE TRIGGER movimientos_proteger;

-- Reglas de edición (fase 4) + capturado_por tampoco se puede cambiar.
CREATE OR REPLACE FUNCTION public.movimientos_antes_de_actualizar()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.anulado THEN
    RAISE EXCEPTION 'Un movimiento anulado no se puede modificar.';
  END IF;
  IF OLD.origen = 'pago_pedido' AND coalesce(current_setting('app.desde_pedido', true), '') <> '1' THEN
    RAISE EXCEPTION 'Este movimiento lo generó un pedido; se corrige desde el pedido.';
  END IF;
  IF OLD.origen = 'chofer' THEN
    IF NOT NEW.anulado THEN
      RAISE EXCEPTION 'Un cobro de chofer no se puede modificar; solo se puede anular.';
    END IF;
    NEW.monto := OLD.monto;
    NEW.categoria_id := OLD.categoria_id;
    NEW.concepto := OLD.concepto;
    NEW.fecha := OLD.fecha;
    NEW.metodo_pago := OLD.metodo_pago;
  END IF;

  NEW.id := OLD.id;
  NEW.numero := OLD.numero;
  NEW.sucursal_id := OLD.sucursal_id;
  NEW.tipo := OLD.tipo;
  NEW.origen := OLD.origen;
  NEW.creado_por := OLD.creado_por;
  NEW.capturado_por := OLD.capturado_por;
  NEW.creado_en := OLD.creado_en;
  NEW.actualizado_en := now();

  IF NEW.anulado THEN
    NEW.anulado_por := public.mi_usuario_id();
    NEW.anulado_en := now();
  ELSE
    NEW.anulado_por := NULL;
    NEW.anulado_en := NULL;
    NEW.motivo_anulacion := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.movimientos_antes_de_actualizar() FROM PUBLIC, anon, authenticated;

-- ── 3. Registrar cobro: el chofer, o un admin a nombre de un chofer ──
-- Se borra la versión de 2 parámetros para que no haya dos funciones con el mismo nombre.
DROP FUNCTION IF EXISTS public.registrar_cobro_chofer(numeric, text);

CREATE OR REPLACE FUNCTION public.registrar_cobro_chofer(
  p_monto numeric,
  p_metodo_pago text,
  p_chofer uuid DEFAULT NULL
)
RETURNS TABLE (id uuid, folio text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_yo record;
  v_chofer record;
  v_cuenta uuid := public.cuenta_choferes_id();
  v_cat uuid;
  v_mov movimientos%ROWTYPE;
BEGIN
  SELECT u.id, u.nombre, u.rol INTO v_yo
    FROM usuarios u WHERE u.auth_user_id = auth.uid() AND u.activo;
  IF v_yo.id IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida.';
  END IF;

  IF v_yo.rol = 'chofer' THEN
    -- El chofer siempre registra a su nombre (se ignora p_chofer).
    v_chofer := v_yo;
  ELSIF v_yo.rol IN ('admin', 'superadmin') THEN
    IF p_chofer IS NULL THEN
      RAISE EXCEPTION 'Elige el chofer que hizo el cobro.';
    END IF;
    SELECT u.id, u.nombre, u.rol INTO v_chofer
      FROM usuarios u WHERE u.id = p_chofer AND u.rol = 'chofer' AND u.activo;
    IF v_chofer.id IS NULL THEN
      RAISE EXCEPTION 'El chofer elegido no existe o no está activo.';
    END IF;
  ELSE
    RAISE EXCEPTION 'No tienes permiso para registrar cobros de choferes.';
  END IF;

  IF v_cuenta IS NULL THEN
    RAISE EXCEPTION 'No existe la cuenta de choferes. Avisa a un administrador.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto debe ser mayor a cero.';
  END IF;
  IF p_monto <> round(p_monto, 2) THEN
    RAISE EXCEPTION 'El monto solo puede tener dos decimales.';
  END IF;
  IF p_metodo_pago IS NULL OR p_metodo_pago NOT IN ('efectivo', 'tarjeta', 'transferencia') THEN
    RAISE EXCEPTION 'Elige efectivo, tarjeta o transferencia.';
  END IF;

  INSERT INTO categorias (sucursal_id, nombre, tipo) VALUES (v_cuenta, 'Cobros de chofer', 'entrada')
  ON CONFLICT (sucursal_id, tipo, lower(trim(nombre))) DO NOTHING;
  SELECT c.id INTO v_cat FROM categorias c
   WHERE c.sucursal_id = v_cuenta AND c.tipo = 'entrada' AND lower(trim(c.nombre)) = 'cobros de chofer';

  INSERT INTO movimientos (sucursal_id, tipo, monto, categoria_id, concepto, fecha, metodo_pago,
                           origen, creado_por, capturado_por)
  VALUES (v_cuenta, 'entrada', p_monto, v_cat, 'Cobro de chofer · ' || v_chofer.nombre,
          (now() AT TIME ZONE 'America/Mexico_City')::date, p_metodo_pago,
          'chofer', v_chofer.id, v_yo.id)
  RETURNING * INTO v_mov;

  RETURN QUERY SELECT v_mov.id, 'MOV-' || lpad(v_mov.numero::text, 6, '0');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.registrar_cobro_chofer(numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobro_chofer(numeric, text, uuid) TO authenticated;

-- PostgREST debe ver la nueva firma de la función de inmediato.
NOTIFY pgrst, 'reload schema';
