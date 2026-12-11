-- ==========================================================
-- Fase 7: un admin puede registrar un cobro sin asignar chofer
--   * registrar_cobro_chofer con p_chofer = NULL, llamada por un admin o superadmin,
--     registra el cobro sin chofer (creado_por = NULL) y guarda quién lo capturó.
--   * El chofer sigue registrando siempre a su nombre.
-- Requiere las fases 1 a 6. Idempotente.
-- ==========================================================

CREATE OR REPLACE FUNCTION public.registrar_cobro_chofer(
  p_monto numeric,
  p_metodo_pago text,
  p_chofer uuid DEFAULT NULL
)
RETURNS TABLE (id uuid, folio text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_yo record;
  v_chofer_id uuid;
  v_chofer_nombre text;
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
    v_chofer_id := v_yo.id;
    v_chofer_nombre := v_yo.nombre;
  ELSIF v_yo.rol IN ('admin', 'superadmin') THEN
    IF p_chofer IS NOT NULL THEN
      SELECT u.id, u.nombre INTO v_chofer_id, v_chofer_nombre
        FROM usuarios u WHERE u.id = p_chofer AND u.rol = 'chofer' AND u.activo;
      IF v_chofer_id IS NULL THEN
        RAISE EXCEPTION 'El chofer elegido no existe o no está activo.';
      END IF;
    END IF;
    -- p_chofer NULL: cobro sin chofer asignado (v_chofer_id queda NULL).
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
  VALUES (v_cuenta, 'entrada', p_monto, v_cat,
          'Cobro de chofer · ' || coalesce(v_chofer_nombre, 'Sin chofer asignado'),
          (now() AT TIME ZONE 'America/Mexico_City')::date, p_metodo_pago,
          'chofer', v_chofer_id, v_yo.id)
  RETURNING * INTO v_mov;

  RETURN QUERY SELECT v_mov.id, 'MOV-' || lpad(v_mov.numero::text, 6, '0');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.registrar_cobro_chofer(numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobro_chofer(numeric, text, uuid) TO authenticated;
