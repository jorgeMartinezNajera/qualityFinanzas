// Reconocer categorías escritas a mano: "salario", "Salarios" y "SALARIOS" son la misma.
//
// Dos nombres son la misma categoría si tienen la misma clave. La clave ignora:
//   - mayúsculas y acentos ("Teléfono" = "telefono")
//   - espacios y signos de puntuación de más ("Luz,  agua" = "luz agua")
//   - singular y plural de cada palabra ("salario" = "salarios", "mes" = "meses",
//     "transporte" = "transportes", "papel" = "papeles")
// No reconoce sinónimos: "Sueldos" y "Salarios" siguen siendo categorías distintas.

/** Texto en minúsculas, sin acentos y con un solo espacio entre palabras. */
export function normalizarTexto(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
}

/**
 * Raíz de una palabra para que singular y plural coincidan.
 * Quita la "s" final y luego la "e" que queda tras una consonante:
 * salarios → salario, meses → mes, transportes/transporte → transport, papeles → papel.
 * Las palabras de hasta 3 letras no se tocan (gas, mes, luz, de).
 */
function raiz(palabra) {
  let p = palabra
  if (p.length <= 3) return p
  if (p.endsWith('s') && !p.endsWith('ss')) p = p.slice(0, -1)
  if (p.length > 3 && p.endsWith('e') && !/[aeiou]/.test(p[p.length - 2])) p = p.slice(0, -1)
  return p
}

/** Clave de comparación de una categoría. */
export function claveCategoria(nombre) {
  return normalizarTexto(nombre).split(' ').filter(Boolean).map(raiz).join(' ')
}

/** Categoría existente que corresponde a lo escrito, o null. */
export function buscarCategoria(categorias, texto) {
  const clave = claveCategoria(texto)
  if (!clave) return null
  return categorias.find(c => claveCategoria(c.nombre) === clave) || null
}

/** Categorías que coinciden en parte con lo escrito (para sugerir), las más cercanas primero. */
export function sugerirCategorias(categorias, texto, limite = 8) {
  const buscado = normalizarTexto(texto)
  const ordenadas = [...categorias].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  if (!buscado) return ordenadas.slice(0, limite)
  const clave = claveCategoria(texto)
  return ordenadas
    .map(c => {
      const nombre = normalizarTexto(c.nombre)
      const exacta = claveCategoria(c.nombre) === clave
      const inicio = nombre.startsWith(buscado) || nombre.split(' ').some(p => p.startsWith(buscado))
      const contiene = nombre.includes(buscado) || claveCategoria(c.nombre).includes(clave)
      return { c, puntos: exacta ? 3 : inicio ? 2 : contiene ? 1 : 0 }
    })
    .filter(x => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, limite)
    .map(x => x.c)
}

/**
 * Nombre con el que se guarda una categoría nueva: sin espacios de más y, si se escribió
 * todo en mayúsculas o todo en minúsculas, con mayúscula inicial ("SALARIOS" → "Salarios").
 */
export function formatearNombreCategoria(texto) {
  const limpio = String(texto || '').trim().replace(/\s+/g, ' ')
  if (!limpio) return ''
  const sinFormato = limpio === limpio.toUpperCase() || limpio === limpio.toLowerCase()
  if (!sinFormato) return limpio
  const minusculas = limpio.toLocaleLowerCase('es')
  return minusculas.charAt(0).toLocaleUpperCase('es') + minusculas.slice(1)
}
