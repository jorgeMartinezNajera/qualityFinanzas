'use client'

// Campo de texto para la categoría de un movimiento.
// Sugiere las categorías ya registradas mientras se escribe y avisa si lo escrito
// corresponde a una existente ("salario" → "Salarios") o si se creará una nueva.

import { useId, useMemo, useState } from 'react'
import { buscarCategoria, formatearNombreCategoria, sugerirCategorias } from '@/lib/categorias'

export default function CampoCategoria({ id, categorias, value, onChange, disabled, placeholder, invalid }) {
  const listaId = useId()
  const [abierto, setAbierto] = useState(false)
  const [activo, setActivo] = useState(-1)

  const coincidencia = useMemo(() => buscarCategoria(categorias, value), [categorias, value])
  const sugerencias = useMemo(() => sugerirCategorias(categorias, value), [categorias, value])
  const mostrarLista = abierto && !disabled && sugerencias.length > 0
    && !(coincidencia && sugerencias.length === 1 && sugerencias[0].nombre === value)

  function elegir(categoria) {
    onChange(categoria.nombre)
    setAbierto(false)
    setActivo(-1)
  }

  function alPresionar(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAbierto(true)
      setActivo(i => Math.min(i + 1, sugerencias.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActivo(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && mostrarLista && activo >= 0) {
      e.preventDefault() // elige la sugerencia en lugar de enviar el formulario
      elegir(sugerencias[activo])
    } else if (e.key === 'Escape' && mostrarLista) {
      e.stopPropagation() // cierra la lista, no el modal
      setAbierto(false)
    }
  }

  const texto = value.trim()

  return (
    <div className="categoria-campo">
      <input
        type="text"
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={mostrarLista}
        aria-controls={listaId}
        aria-activedescendant={mostrarLista && activo >= 0 ? `${listaId}-${activo}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        className={invalid ? 'invalid' : ''}
        onChange={e => { onChange(e.target.value); setAbierto(true); setActivo(-1) }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setAbierto(false)}
        onKeyDown={alPresionar}
      />

      {mostrarLista && (
        <ul className="categoria-sugerencias" id={listaId} role="listbox">
          {sugerencias.map((c, i) => (
            <li
              key={c.id}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={i === activo}
              className={`${i === activo ? 'activa' : ''} ${coincidencia?.id === c.id ? 'coincide' : ''}`}
              // mousedown en lugar de click: se elige antes de que el campo pierda el foco.
              onMouseDown={e => { e.preventDefault(); elegir(c) }}
            >
              {c.nombre}
            </li>
          ))}
        </ul>
      )}

      {!disabled && texto && (
        coincidencia ? (
          <p className="categoria-estado existente">
            Se registrará en la categoría existente <strong>{coincidencia.nombre}</strong>.
          </p>
        ) : (
          <p className="categoria-estado nueva">
            Categoría nueva: se creará <strong>{formatearNombreCategoria(texto)}</strong>.
          </p>
        )
      )}
    </div>
  )
}
