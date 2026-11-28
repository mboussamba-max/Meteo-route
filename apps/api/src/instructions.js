// Météo-Route — © 2026 IDEAL Consulting. Instructions de guidage en français (manœuvres OSRM).

const DIR = {
  left: 'à gauche', right: 'à droite', 'slight left': 'légèrement à gauche', 'slight right': 'légèrement à droite',
  'sharp left': 'franchement à gauche', 'sharp right': 'franchement à droite', straight: 'tout droit', uturn: 'demi-tour',
}
const ordinal = (n) => (n === 1 ? '1re' : `${n}e`)
const onto = (name) => (name ? ` sur ${name}` : '')

export function frInstruction({ maneuver: m, name }) {
  const dir = DIR[m.modifier] ?? ''
  switch (m.type) {
    case 'depart': return `Partez${onto(name)}`
    case 'arrive': return 'Vous êtes arrivé à destination'
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn':
      return m.exit ? `Au rond-point, prenez la ${ordinal(m.exit)} sortie${onto(name)}` : `Prenez le rond-point${onto(name)}`
    case 'exit roundabout':
    case 'exit rotary': return `Sortez du rond-point${onto(name)}`
    case 'continue':
    case 'new name': return m.modifier && m.modifier !== 'straight' ? `Continuez ${dir}${onto(name)}` : `Continuez tout droit${onto(name)}`
    case 'fork': return `À l'embranchement, restez ${dir}${onto(name)}`
    case 'merge': return `Rejoignez la voie ${dir}${onto(name)}`
    case 'on ramp': return `Prenez la bretelle ${dir}${onto(name)}`
    case 'off ramp': return `Sortez ${dir}${onto(name)}`
    case 'end of road': return `Au bout de la route, tournez ${dir}${onto(name)}`
    default: return m.modifier === 'uturn' ? `Faites demi-tour${onto(name)}` : `Tournez ${dir}${onto(name)}`
  }
}

// Icône simplifiée pour le bandeau : angle de la flèche (degrés) ou 'roundabout' / 'arrive'
export function iconOf({ maneuver: m }) {
  if (m.type === 'arrive') return 'arrive'
  if (/roundabout|rotary/.test(m.type)) return 'roundabout'
  const a = { straight: 0, 'slight right': 45, right: 90, 'sharp right': 135, uturn: 180, 'sharp left': -135, left: -90, 'slight left': -45 }
  return String(a[m.modifier] ?? 0)
}
