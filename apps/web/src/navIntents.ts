// Clarys — © 2026 IDEAL Consulting. Ce que le conducteur dit au GPS, et ce qu'il veut.
// Compréhension locale, instantanée et sans réseau pour les questions de conduite.

export type NavIntent =
  | 'time'      // « combien de temps encore ? », « à quelle heure j'arrive ? »
  | 'distance'  // « il reste combien de kilomètres ? »
  | 'next'      // « où je tourne ? », « c'est quoi la prochaine étape ? »
  | 'jams'      // « il y a des bouchons devant ? »
  | 'better'    // « trouve un trajet plus rapide », « il y a mieux ? »
  | 'report'    // « signale un bouchon », « je suis bloqué »
  | 'clear'     // « ça roule ici », « c'est dégagé »
  | 'mute' | 'unmute' | 'repeat' | 'stop'
  | 'speed'     // « je roule à combien ? »
  | 'help'      // « qu'est-ce que je peux te demander ? »
  | 'ask'       // tout le reste → assistant (situation d'un quartier, etc.)

// Limites de mot compatibles avec les accents
const W = (alts: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, 'iu')

const RULES: [NavIntent, RegExp][] = [
  ['stop', W(`arr[eê]te(?:r)? (?:le )?(?:guidage|gps|navigation)|stop(?:pe)? (?:le )?(?:guidage|gps)|fin du guidage|termine(?:r)? (?:le )?(?:guidage|trajet)`)],
  ['unmute', W(`remets? (?:la )?voix|r[ée]active (?:la )?voix|parle(?:-moi)? (?:à nouveau|encore)|voix on`)],
  ['mute', W(`tais[- ]toi|coupe (?:la )?voix|silence|chut|mode silencieux|voix off`)],
  ['repeat', W(`r[ée]p[eè]te|redis|tu peux redire|j'ai pas compris|pardon`)],
  ['report', W(`signale(?:r)?(?: un)? (?:bouchon|embouteillage)|je suis (?:dans un bouchon|bloqu[ée]|coinc[ée])|(?:ça|ca) bouche ici|(?:ça|ca) n'avance (?:pas|plus)|on n'avance (?:pas|plus)|bouchon ici`)],
  ['clear', W(`(?:ça|ca) roule (?:ici|bien)|c'est d[ée]gag[ée]|(?:ça|ca) circule (?:bien|ici)|plus de bouchon`)],
  ['better', W(`(?:plus|un) (?:rapide|court)|meilleur (?:trajet|itin[ée]raire|chemin)|autre (?:trajet|chemin|itin[ée]raire|route)|il y a mieux|recalcule|[ée]vite(?:r)? (?:le |les )?(?:bouchons?|embouteillages?)|contourne(?:r)?`)],
  ['jams', W(`bouchons?|embouteillages?|(?:ça|ca) bouche|(?:ça|ca) roule|circulation|trafic`)],
  ['next', W(`prochaine?(?: [ée]tape| direction| sortie| instruction)?|o[uù] (?:je )?tourne|je tourne o[uù]|quelle direction|ensuite|apr[eè]s (?:ça|ca)|o[uù] (?:je )?vais|je (?:prends|vais) o[uù]`)],
  ['distance', W(`combien de (?:kilom[eè]tres?|km|m[eè]tres?)|(?:quelle )?distance|c'est loin|encore loin`)],
  ['time', W(`combien de temps|(?:à )?quelle heure|quand (?:est-ce que )?(?:j'arrive|on arrive|j'y suis|j'y serai)|heure d'arriv[ée]e|il reste combien|temps restant|dans combien|j'arrive quand|on arrive quand`)],
  ['speed', W(`je roule à combien|ma vitesse|quelle vitesse|vitesse`)],
  ['help', W(`aide|qu'est-ce que (?:je peux|tu peux|tu sais)|que (?:peux|sais)-tu|tu sais faire quoi`)],
]

/** Intention reconnue ; une question sur un AUTRE lieu (« la situation à Owendo ? ») part à l'assistant. */
/** Retire l'appel en début de phrase : « Clarys, … », « Dis Clarys … », « OK Clarys … » */
export const stripWake = (text: string) => text.replace(/[’‘`´]/g, "'").replace(/^\s*(?:(?:ok|okay|hey|eh|dis|salut|bonjour|allô|allo)[\s,]+)?clar[iy]ss?e?[\s,:;!.?]*/iu, '').trim()

export function navIntent(text: string): NavIntent {
  const t = stripWake(text)
  if (!t) return 'help'
  // « bouchons à Owendo », « ça roule côté Akanda ? » : question sur un autre lieu → assistant
  const otherPlace = /(?<![\p{L}\p{N}])(?:côté|cote|vers|à|au|aux|sur|dans|quartier)\s+(?!ici|devant|là|mon|ma|la route|le trajet|quel|quelle|combien|peu près|nouveau)\p{L}/iu.test(t)
    && !W(`devant|ici|mon trajet|sur (?:ma|la) route|sur le trajet`).test(t)
  for (const [intent, re] of RULES) {
    if (re.test(t)) {
      if ((intent === 'jams' || intent === 'time') && otherPlace) return 'ask'
      return intent
    }
  }
  return 'ask'
}

export const NAV_HELP = 'Je suis Clarys. Vous pouvez me demander : combien de temps encore, où je tourne, y a-t-il des bouchons devant, trouve un trajet plus rapide. Vous pouvez aussi dire : signale un bouchon, appelle Maman, appelle Paul sur WhatsApp, préviens Paul que j’arrive, coupe la voix, ou arrête le guidage. Et me poser une question sur un quartier, par exemple : la situation à Owendo.'
