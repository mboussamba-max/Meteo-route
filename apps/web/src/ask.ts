// Météo-Route — © 2026 IDEAL Consulting. Compréhension des questions posées à l'assistant (français courant).
import type { Place } from './api'
import { stripWake } from './navIntents.ts'

export type AssistantReply = {
  answer: string
  place: Place
  zone: { state: string; trend: 'hausse' | 'baisse' | 'stable'; jams: { name: string; level: 1 | 2 | 3; source: string }[] }
  advice: null | {
    verdict: 'maintenant' | 'attendre'; gainMin: number
    best: { offset: number; departAt: string; eta: number; arriveAt: string }
    now: { eta: number; arriveAt: string }
    forecast: { offset: number; departAt: string; eta: number; arriveAt: string }[]
  }
}

// Limites de mot compatibles avec les accents (\b de JavaScript ignore « à », « ç », « é »…)
const W = (alts: string, flags = 'giu') => new RegExp(`(?<![\\p{L}\\p{N}'’-])(?:${alts})(?![\\p{L}\\p{N}'’-])`, flags)

const TIMING = W(`quand|heure|maintenant|tout de suite|plus tard|apr[eè]s|attendre|partir|pars|partirai|y aller|aller|trajet|itin[ée]raire|route|arriver|temps|bon moment|quel moment`, 'iu')
// Prépositions qui introduisent le lieu, de la plus parlante à la plus vague
const STRONG = W(`(?:du\\s+)?c[oô]t[eé](?:\\s+d[eu])?|vers|en direction d[eu]|direction|aller\\s+(?:à|a|au|aux|vers|sur)|quartier|zone d[eu]|secteur d[eu]|au niveau d[eu]`)
const MEDIUM = W(`à|a|au|aux|pour|sur|dans|par`)
// Ce qui suit le lieu et n'en fait pas partie
const TAIL = new RegExp(`\\s*(?:[?,.!;:]|(?<![\\p{L}'’-])(?:maintenant|tout de suite|plus tard|apr[eè]s|ce soir|ce matin|cet apr[eè]s-midi|demain|aujourd'hui|stp|svp|s'il (?:te|vous) pla[iî]t|ou|je|j'|est[- ]ce|quand|vaut|faut|dois|merci|actuellement|en ce moment|là)(?![\\p{L}'’-])).*$`, 'iu')
const ARTICLE = /^(?:le|la|les|l'|l’|un|une|du|des|de)\s+|^(?:l'|l’)/iu
const FILLER = W(`quelle?|est|la|le|les|situation|trafic|circulation|comment|ça|ca|roule|circule|bouchonne|bouchons?|embouteillages?|il y a|y a-t-il|des|de|du|côté|cote|vers|à|a|au|aux|pour|je|veux|vais|aller|y|partir|pars|maintenant|plus|tard|après|apres|ou|quand|est-ce|que|qu'|c'est|bon|moment|stp|svp|en|ce|moi|il|vaut|mieux|dois|faut|quel|état|etat`)
const isFiller = (s: string) => s.replace(FILLER, ' ').replace(/[\s'’-]+/g, '').length < 2

// Tous les candidats après chaque préposition, du dernier au premier
function candidatesAfter(q: string, re: RegExp): string[] {
  const out: string[] = []
  let m: RegExpExecArray | null
  re.lastIndex = 0
  while ((m = re.exec(q))) {
    const rest = q.slice(m.index + m[0].length).trim()
    if (rest) out.push(rest)
  }
  return out.reverse()
}

function clean(s: string) {
  return s.replace(TAIL, '').replace(ARTICLE, '').replace(/\s+/g, ' ').trim()
}

/** Extrait le lieu et l'intention (« quand partir ? ») d'une question */
export function parseQuestion(question: string): { placeText: string | null; wantsTiming: boolean } {
  const q = stripWake(question)
  const wantsTiming = TIMING.test(q)
  for (const re of [STRONG, MEDIUM]) {
    for (const after of candidatesAfter(q, re)) {
      const place = clean(after)
      if (place.length >= 2 && !isFiller(place)) return { placeText: place, wantsTiming }
    }
  }
  // Question réduite au lieu (« PK8 ? », « Trafic Mont-Bouët »)
  const rest = q.replace(/[?,.!;:]/g, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim()
  return { placeText: rest.length >= 2 ? rest : null, wantsTiming }
}
