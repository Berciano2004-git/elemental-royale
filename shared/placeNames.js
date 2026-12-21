// Nombres visibles de los lugares de Mapa de Aventura. Los ids salen del
// documento original y se usan en el minimapa y en el mapa grande (tecla M).

export const PLACE_NAMES = {
  cueva: 'Cueva del Eco',
  santuario: 'Santuario',
  aldea: 'Aldea Olvidada',
  grieta: 'La Grieta',
  bruma: 'Bosque de la Bruma',
  ciudad: 'Ciudad Estelar',
  ruinasd: 'Ruinas del Desierto',
  puente: 'Puente del Río',
  colinas: 'Colinas Doradas',
  ygg: 'Yggdrasil',
  cementerio: 'Cementerio Olvidado',
  arena: 'Arena Antigua',
  templo: 'Templo Antiguo',
  circulo: 'Círculo de Piedra',
  poi0: 'Atalaya del Este',
  poi1: 'Puesto del Norte',
  poi2: 'Colinas del Oeste',
  poi3: 'Campamento del Bosque',
  poi4: 'Velas del Lago',
  poi5: 'Ruinas del Norte',
  poi6: 'Puente Viejo',
  poi7: 'Choza del Pantano',
  poi8: 'Torre de Vigía',
  poi9: 'Mercado de la Costa',
  poi10: 'Círculo de Runas',
  poi11: 'Molino del Sur',
  poi12: 'Fuerte del Centro',
  poi13: 'Escalera del Sol',
  poi14: 'Trono de Piedra',
  poi15: 'Paso del Norte',
  poi16: 'Refugio Helado',
  poi17: 'Pozo del Bosque',
  poi18: 'Ruinas del Río',
  poi19: 'Mirador del Este',
};

export function placeName(id) {
  if (PLACE_NAMES[id]) return PLACE_NAMES[id];
  const m = /^poi(\d+)$/.exec(id || '');
  if (m) return `Lugar ${Number(m[1]) + 1}`;
  return String(id || 'Lugar');
}
