'use client'

// Registro de cobros de choferes: solo monto y cómo se pagó.
// - El chofer registra a su nombre.
// - Admin y superadmin eligen el chofer; el cobro queda a nombre del chofer y se guarda quién lo capturó.
// Cada cobro entra como ingreso a la cuenta de choferes (supabase/fase6_cobros_por_admin.sql).

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { esAdministrador } from '@/lib/permisos'
import { usePanel } from '@/components/panel/PanelProvider'
import { EsqueletoTabla } from '@/components/panel/Esqueleto'
import { METODOS_PAGO, dinero, hoyISO } from '@/lib/pedidos'

const MONTO_REGEX = /^\d+(\.\d{1,2})?$/
const NOMBRE_CUENTA = 'Ingresos chofer'
// Opción del selector para que un admin registre un cobro sin asignarlo a un chofer.
const SIN_CHOFER = 'sin-chofer'
const OPCION_SIN_CHOFER = { id: null, nombre: 'Sin chofer asignado' }

const COLUMNAS_COBRO = [
  'id, numero, monto, metodo_pago, creado_en, anulado, motivo_anulacion, creado_por, capturado_por',
  'chofer:usuarios!movimientos_creado_por_fkey(nombre)',
  'capturo:usuarios!movimientos_capturado_por_fkey(nombre)',
].join(', ')

function hora(valor) {
  return new Date(valor).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
}

export default function CobrosPage() {
  const { usuario: yo, cuentaChoferes, leerCache, guardarCache } = usePanel()
  const esAdmin = esAdministrador(yo)
  const nombreCuenta = cuentaChoferes?.nombre || NOMBRE_CUENTA

  const [choferes, setChoferes] = useState(() => leerCache('choferes-activos') || [])
  const [choferId, setChoferId] = useState('')
  const [monto, setMonto] = useState('')
  const [metodo, setMetodo] = useState('efectivo')
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState('')
  const [cobros, setCobros] = useState(() => leerCache('cobros') || null) // null = aún no llegan
  const montoRef = useRef(null)

  // Chofer: solo sus cobros de hoy. Admin: los de todos los choferes de hoy.
  const cargarCobros = useCallback(async () => {
    let query = supabase
      .from('movimientos')
      .select(COLUMNAS_COBRO)
      .eq('origen', 'chofer')
      .eq('fecha', hoyISO())
      .order('creado_en', { ascending: false })
    if (!esAdmin) query = query.eq('creado_por', yo.id)
    const { data, error: e } = await query
    if (e) { setError(e.message); return }
    setCobros(data || [])
    guardarCache('cobros', data || [])
  }, [esAdmin, yo.id, guardarCache])

  useEffect(() => {
    const timer = setTimeout(cargarCobros, 0)
    return () => clearTimeout(timer)
  }, [cargarCobros])

  useEffect(() => {
    if (!esAdmin) return
    let activo = true
    supabase.from('usuarios').select('id, nombre').eq('rol', 'chofer').eq('activo', true).order('nombre')
      .then(({ data }) => {
        if (!activo || !data) return
        setChoferes(data)
        guardarCache('choferes-activos', data)
      })
    return () => { activo = false }
  }, [esAdmin, guardarCache])

  const choferElegido = !esAdmin ? yo
    : choferId === SIN_CHOFER ? OPCION_SIN_CHOFER
    : choferes.find(c => c.id === choferId)

  function revisar(event) {
    event.preventDefault()
    setMensaje('')
    if (esAdmin && !choferElegido) {
      setError('Elige el chofer que hizo el cobro, o "Sin chofer asignado".')
      return
    }
    const limpio = monto.trim().replace(',', '.')
    if (!MONTO_REGEX.test(limpio) || !(Number(limpio) > 0)) {
      setError('Escribe un monto mayor a cero (máximo dos decimales).')
      montoRef.current?.focus()
      return
    }
    setError('')
    setMonto(limpio)
    setConfirmando(true)
  }

  async function registrar() {
    setEnviando(true)
    const { data, error: e } = await supabase.rpc('registrar_cobro_chofer', {
      p_monto: Number(monto),
      p_metodo_pago: metodo,
      p_chofer: esAdmin ? choferElegido.id : null,
    })
    setEnviando(false)
    setConfirmando(false)
    if (e) { setError(e.message); return }
    const folio = data?.[0]?.folio
    const aNombre = !esAdmin ? ''
      : choferElegido.id ? ` a nombre de ${choferElegido.nombre}` : ' sin chofer asignado'
    setMensaje(`Cobro de ${dinero(monto)} en ${METODOS_PAGO[metodo].toLowerCase()} registrado${aNombre}${folio ? ` (${folio})` : ''}.`)
    setMonto('')
    setMetodo('efectivo')
    await cargarCobros()
  }

  const cargando = cobros === null
  const vigentes = (cobros || []).filter(c => !c.anulado)
  const totalHoy = vigentes.reduce((s, c) => s + Number(c.monto), 0)
  const porMetodo = Object.keys(METODOS_PAGO)
    .map(m => [m, vigentes.filter(c => c.metodo_pago === m).reduce((s, c) => s + Number(c.monto), 0)])
    .filter(([, total]) => total > 0)

  return (
    <main className="extension-page cobros-page">
      {error && <p className="extension-alert error" role="alert">{error}</p>}
      {mensaje && <p className="extension-alert success" role="status">{mensaje}</p>}

      <form className="extension-card cobro-form" onSubmit={revisar}>
        <h2>{esAdmin ? 'Registrar cobro de un chofer' : 'Registrar cobro'}</h2>

        {esAdmin && (
          <label>Chofer
            <select value={choferId} disabled={confirmando} onChange={e => { setChoferId(e.target.value); setError('') }}>
              <option value="">Selecciona…</option>
              <option value={SIN_CHOFER}>{OPCION_SIN_CHOFER.nombre}</option>
              {choferes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
        )}

        <label>Monto cobrado
          <span className="cobro-monto">
            <span aria-hidden="true">$</span>
            <input
              ref={montoRef}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={monto}
              disabled={confirmando}
              onChange={e => { setMonto(e.target.value.replace(/[^\d.,]/g, '')); setError('') }}
            />
          </span>
        </label>

        <fieldset className="cobro-metodos" disabled={confirmando}>
          <legend>¿Cómo pagó?</legend>
          {Object.entries(METODOS_PAGO).map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              className={`cobro-metodo ${metodo === valor ? 'activo' : ''}`}
              aria-pressed={metodo === valor}
              onClick={() => setMetodo(valor)}
            >
              {texto}
            </button>
          ))}
        </fieldset>

        {confirmando ? (
          <div className="cobro-confirmar" role="alertdialog" aria-label="Confirmar cobro">
            <p>
              ¿Registrar <strong>{dinero(monto)}</strong> en <strong>{METODOS_PAGO[metodo].toLowerCase()}</strong>
              {esAdmin && (choferElegido?.id
                ? <> a nombre de <strong>{choferElegido.nombre}</strong></>
                : <> <strong>sin chofer asignado</strong></>)}?
            </p>
            <p className="extension-hint">Una vez registrado, solo un administrador puede anularlo.</p>
            <div className="cobro-confirmar-botones">
              <button type="button" className="btn btn-ghost" disabled={enviando} onClick={() => setConfirmando(false)}>Corregir</button>
              <button type="button" className="btn btn-primary" disabled={enviando} onClick={registrar}>
                {enviando ? 'Guardando…' : 'Sí, registrar'}
              </button>
            </div>
          </div>
        ) : (
          <button className="btn btn-primary cobro-enviar" type="submit">Registrar cobro</button>
        )}
        <p className="extension-hint cobro-nota">
          {esAdmin
            ? <>Se registra a nombre del chofer elegido (o sin chofer) en la cuenta {nombreCuenta}, con la fecha y hora actuales. Queda anotado que lo capturaste tú.</>
            : <>Se registra a nombre de {yo.nombre} en la cuenta {nombreCuenta}, con la fecha y hora actuales.</>}
        </p>
      </form>

      <section className="extension-card">
        <div className="operations-header">
          <h2>{esAdmin ? 'Cobros de choferes de hoy' : 'Mis cobros de hoy'}</h2>
          <span className="count-badge">{cargando ? 'Cargando…' : dinero(totalHoy)}</span>
        </div>
        {porMetodo.length > 1 && (
          <p className="extension-hint">{porMetodo.map(([m, t]) => `${METODOS_PAGO[m]} ${dinero(t)}`).join(' · ')}</p>
        )}
        {cargando ? (
          <EsqueletoTabla filas={3} columnas={3} />
        ) : cobros.length === 0 ? (
          <p className="extension-hint">Aún no hay cobros registrados hoy.</p>
        ) : (
          <ul className="cobros-lista">
            {cobros.map(c => {
              const capturoOtro = c.capturado_por && c.capturado_por !== c.creado_por
              return (
                <li key={c.id} className={c.anulado ? 'anulado' : ''}>
                  <span className="cobros-hora">{hora(c.creado_en)}</span>
                  <span className="cobros-metodo">
                    {esAdmin ? <>{c.chofer?.nombre || OPCION_SIN_CHOFER.nombre} · {METODOS_PAGO[c.metodo_pago]}</> : METODOS_PAGO[c.metodo_pago]}
                    {capturoOtro && <span className="row-meta">Capturó {c.capturo?.nombre || 'un administrador'}</span>}
                    {c.anulado && <span className="row-meta">Anulado: {c.motivo_anulacion}</span>}
                  </span>
                  <strong className="cobros-monto">{dinero(c.monto)}</strong>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}
