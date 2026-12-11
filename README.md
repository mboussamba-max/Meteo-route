# Clarys

*(anciennement Météo-Route)*

**Le bulletin trafic de l'Afrique — né à Libreville.** Vous dites où vous allez : Clarys calcule le trajet le plus rapide en contournant les embouteillages et affiche les points chauds en rouge sur la carte.

© 2026 IDEAL Consulting · Libreville, Gabon. Tous droits réservés.

---

## 1. Le constat de départ

| Source | Trafic temps réel au Gabon ? | Gratuit ? |
|---|---|---|
| TomTom Traffic | **Non** (routage seulement, pas de trafic Gabon) | Offre gratuite limitée |
| Google Maps (couche trafic) | Partiel | **Non** (API payante) |
| Waze | Oui, quand il y a des utilisateurs | **Non** (pas d'API publique) |
| OpenStreetMap + Valhalla/OSRM | Pas de trafic | **Oui**, sans limite si auto-hébergé |

Aucun service gratuit ne fournit le trafic de Libreville en temps réel. Clarys le **produit** donc lui-même, à partir de deux sources :

1. **Les signalements** (le temps réel) : bouton « Dense / Bouchon / Bloqué » (valable 45 min) et détection automatique par le GPS des conducteurs (20 min, prolongée à chaque nouvelle confirmation). Trait plein sur la carte.
2. **12 points chauds connus**, positions vérifiées sur OpenStreetMap (Mont-Bouët, Nzeng-Ayong, Démocratie, Charbonnages, IAI, PK5/8/12, Rio…), dont l'intensité est estimée selon l'heure (pointes 6h30–9h, 12h–14h30, 16h30–19h30). Pointillés sur la carte, grands axes uniquement : c'est une probabilité, pas un constat.
   + **6 repères positionnés automatiquement depuis OpenStreetMap** au démarrage du serveur (requête Overpass, jamais de coordonnées saisies à la main) : **Bord de mer** (corridor Poste centrale → Sainte-Marie, tracé sur la route elle-même), **Pont Nomba**, **Carrefour Acaé**, **Rond-point de la Cité des Ailes**, **Feux des Affaires étrangères**, **Ancienne Sobraga**. Un repère introuvable dans OSM n'est pas affiché ; l'état est visible sur `/api/landmarks`.

Un signalement en direct remplace toujours l'estimation du point chaud voisin.

## 2. Comment le trajet est choisi

1. Valhalla (moteur open source, carte OSM du Gabon) calcule l'itinéraire normal et 2 alternatives.
2. Il recalcule un itinéraire en **excluant** les zones « Bouchon » et « Bloqué ».
3. Chaque candidat reçoit un retard par point chaud traversé (Dense +3 min, Bouchon +8 min, Bloqué +15 min).
4. Le plus rapide **avec trafic** est recommandé, avec le temps gagné. Le calcul se refait automatiquement toutes les 2 minutes.

## 3. Lieu introuvable ? Un point sur la carte

- Bouton **repère** à côté des champs Départ et Destination, ou lien « Placer un point sur la carte » quand la recherche ne trouve rien : on touche la carte à l'endroit voulu.
- **Appui long** sur la carte (clic droit sur ordinateur) : menu « Aller ici / Partir d'ici ».
- Les repères de départ et d'arrivée se **déplacent au doigt** pour ajuster l'emplacement exact.
- Le point reçoit automatiquement le nom du lieu le plus proche (« Près de … », géocodage inverse OSM), sinon ses coordonnées.

## 3 quinquies. Ouverture à la France (Gabonais de l'étranger)

Clarys couvre désormais **l'Afrique, la France métropolitaine et la Corse** (`ZONES` dans `africa.js` / `africa.ts`, test `inCoverage`) :

- carte, recherche de lieux, itinéraires, signalements, assistant et agent fonctionnent à Paris, Lyon, Marseille, Lille, Bordeaux, Ajaccio… ;
- **trafic réel TomTom** sur toute la France (tuiles et itinéraires, mêmes plafonds quotidiens) ;
- les **radios gabonaises** restent épinglées en tête, partout dans le monde ;
- l'agent parle à l'heure locale du téléphone (Europe/Paris en France).

Les pays voisins (Belgique, Suisse, Espagne, Royaume-Uni…) restent hors zone : voile gris sur la carte.

## 3 quater. Parler à Clarys pendant la conduite

En mode GPS, le bouton **Parler à Clarys** : on parle, Clarys répond **à voix haute** (et par écrit au-dessus du bouton). On peut commencer par « Clarys, … ».

| On dit | Clarys |
|---|---|
| « Combien de temps encore ? », « À quelle heure j'arrive ? » | temps restant et heure d'arrivée |
| « C'est encore loin ? » | distance restante |
| « Où je tourne ? », « Et ensuite ? » | prochaine manœuvre |
| « Il y a des bouchons devant ? » | prochain bouchon sur le trajet, ou aucun |
| « Trouve un trajet plus rapide », « Évite les bouchons » | recalcule et bascule si c'est plus rapide |
| « Signale un bouchon », « Je suis bloqué » / « C'est dégagé » | signale / lève un bouchon à la position actuelle |
| « Coupe la voix » / « Remets la voix », « Répète », « Arrête le guidage » | commandes |
| « La situation à Owendo ? » | analyse de l'assistant (zone + tendance) |

Les questions de conduite sont comprises **sur le téléphone, sans réseau**, et répondues à partir de l'état réel du guidage (`apps/web/src/navIntents.ts`, 26 tournures testées). Clarys se tait dès qu'on appuie sur le bouton.

## 3 quater. Clarys agent : elle agit, elle ne récite plus

Clarys comprend la demande avec le modèle de langue (Gemini, appel de fonctions) et **utilise elle-même ses outils** avant de répondre :

| Vous dites | Clarys fait |
|---|---|
| « Je veux aller à Glass, quel est le meilleur itinéraire ? » | `chercher_lieu` → `itineraire` (bouchons + TomTom) → trajet affiché sur la carte, durée réelle annoncée |
| « …on y va » / question posée pendant le GPS | le guidage démarre (ou repart vers la nouvelle destination) |
| « Lance Top FM 105.5 » | la radio démarre (flux vérifié, sinon annuaire) |
| « Station-service la plus proche ? », « un GAB » | `lieu_proche` (OSM + TomTom) puis trajet si vous voulez y aller |
| « Je pars maintenant ou à 18 h pour Owendo ? » | `conseil_depart` (prévision sur 2 h) |
| « Appelle Maman sur WhatsApp », « préviens Paul que j'arrive » | bouton d'appel ou message avec l'heure d'arrivée (contacts lus sur le téléphone uniquement) |
| « Coupe la musique », « signale un bouchon », « tais-toi » | action immédiate |

- **Outils serveur** (`apps/api/src/agent.js`) : chercher_lieu, itineraire, conseil_depart, etat_zone, lieu_proche. **Actions téléphone** renvoyées à l'appli (`apps/web/src/agent.ts`) : afficher_itineraire, demarrer_gps, arreter_gps, lancer_radio, arreter_musique, appeler, prevenir_arrivee, afficher_lieux, signaler_bouchon, voix.
- Le modèle n'a pas le droit d'inventer une durée, une heure ou un bouchon : il ne répète que les résultats des outils. 6 tours d'outils au plus par demande.
- Mémoire de conversation courte (8 messages), en mémoire du téléphone seulement, partagée entre la fenêtre Clarys et le GPS : « et si je pars à 19 h ? » fonctionne.
- Les commandes de conduite simples (temps restant, prochaine direction, vitesse…) restent traitées instantanément sur le téléphone. Si l'agent est indisponible (quota, réseau), l'ancien assistant prend le relais.
- Variable optionnelle `AGENT_MODEL` pour utiliser un modèle différent de `LLM_MODEL` pour l'agent.

## 3 ter. Assistant trafic (Clarys)

Bouton **Demander** (bulle verte) : on pose une question en français courant, au clavier ou **à la voix** (« Quelle est la situation côté Akanda ? », « Je vais à Owendo, je pars maintenant ou après ? »).

1. **Compréhension** (téléphone) : extraction du lieu et de l'intention (`apps/web/src/ask.ts`, 12 tournures testées), localisation du lieu (recherche OSM).
2. **Analyse** (serveur, `apps/api/src/assistant.js`), entièrement calculée sur les données réelles :
   - **Situation** dans un rayon de 2,5 km (fluide → très chargée) et **tendance** : comparaison maintenant / +30 min / +60 min, plus l'élan des signalements des 15 dernières minutes.
   - **Meilleur moment de départ** : durée du trajet pour un départ maintenant, +15, +30, +45, +60, +90, +120 min. Les bouchons constatés suivent la courbe des heures de pointe ; les estimations suivent le profil horaire. Conseil « partez maintenant » si attendre fait gagner moins de 5 min, sinon l'heure idéale et le gain.
3. **Réponse** : texte, pastilles (état, tendance, verdict), graphique de la durée selon l'heure de départ, bouton « Voir le trajet sur la carte ». Lue à voix haute si la question a été dictée.

**Modèle de langue (optionnel)** : avec `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (passerelle compatible OpenAI, par exemple **OmniRoute**), la réponse est reformulée plus naturellement ; le modèle reçoit les faits calculés et a interdiction de modifier ou d'inventer un chiffre. Sans ces variables, l'assistant fonctionne avec ses phrases calculées.

Configuration retenue en production : **Google Gemini (offre gratuite)** — `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`, `LLM_MODEL=gemini-flash-latest`, `LLM_API_KEY` = clé créée sur aistudio.google.com (collée dans Render, jamais dans le dépôt). En cas d'erreur ou de quota dépassé, l'assistant revient automatiquement à ses phrases calculées.

## 3 bis. Mode GPS

Bouton **Démarrer le GPS** sous le trajet recommandé :

- Vue 3D qui suit le véhicule, flèche de la prochaine manœuvre, distance, « Puis : … », heure d'arrivée et vitesse.
- **Guidage vocal en français** (à 400 m puis au moment de tourner), coupure possible.
- **Alerte bouchon devant** : bandeau rouge et annonce vocale à 1,5 km.
- **Recalcul automatique** si vous sortez du trajet, et toutes les 3 min si un trajet plus rapide apparaît (gain d'au moins 2 min).
- **Le GPS signale à votre place** : la détection mesure l'avancée réelle sur l'itinéraire (pas la vitesse instantanée, trop bruitée) : moins de 5 km/h de moyenne sur 2 min → Bloqué, moins de 10 km/h sur 2 min → Bouchon, moins de 15 km/h sur 3 min → Dense. Il faut avoir roulé à 20 km/h ou plus dans les 5 min, un GPS précis à 30 m, être sur le trajet et encore au pas au moment de la détection (un feu rouge ne déclenche rien). Le **tronçon exact** parcouru au pas est envoyé et tracé sur la carte. Un bouchon déjà connu à moins de 200 m est **confirmé** (niveau moyenné) au lieu d'être dupliqué. Traverser une zone signalée à plus de 30 km/h (3 positions de suite) la déclare dégagée.
- L'écran reste allumé pendant le guidage.

Seule la position d'un bouchon détecté est envoyée au serveur ; le trajet de l'utilisateur n'est jamais enregistré.

## 4. Stack

| Couche | Choix | Pourquoi |
|---|---|---|
| Front | React 19 + Vite 8 + TypeScript | Votre stack habituelle |
| Carte | MapLibre GL 6 + tuiles **OpenFreeMap** | Carte vectorielle, gratuite, sans clé |
| Routage | **Valhalla** auto-hébergé (Docker) | Gratuit, sait exclure des zones |
| Recherche de lieux | Photon (tolère les fautes) + Nominatim + noms de la carte + repères locaux, interrogés depuis le téléphone | Gratuit |
| API | Node 24 + Hono + SQLite intégré (`node:sqlite`) | Léger, aucune base externe |

## 5. Lancer

```bash
docker compose up -d --build
# → http://localhost:8080
```

Au premier démarrage, Valhalla télécharge la carte OSM du Gabon (quelques dizaines de Mo) et construit ses tuiles : comptez 5 à 15 minutes avant que les itinéraires répondent (`docker compose logs -f valhalla`).

**Développement sans Docker :**

```bash
cd apps/api && npm i && ROUTER_ENGINE=osrm npm run dev   # repli sur OSRM public
cd apps/web && npm i && npm run dev                       # http://localhost:5173
cd apps/api && npm test && cd ../web && npm test         # tests API + détection
```

## 6. Déploiement Render (production actuelle)

Un seul service Docker (`Dockerfile` à la racine + `render.yaml`) : l'API sert aussi l'interface, et le calcul de trajet passe par OSRM.

1. Pousser ce dépôt sur GitHub (`mboussamba-max/meteo-route`).
2. Render → **New → Blueprint** → choisir le dépôt → **Apply**.
3. L'application est en ligne sur `https://meteo-route.onrender.com` (ou le nom proposé par Render) ; chaque push sur `main` la redéploie.

Bon à savoir :
- **Offre gratuite** : le service se met en veille après 15 min sans visite (environ 1 min de réveil). Pour un usage réel, passer en plan *Starter*.
- **Signalements** : stockés en SQLite dans `/tmp`, donc effacés à chaque redémarrage. C'est acceptable puisqu'ils expirent de toute façon après 45 min.
- **Routage** : le serveur public OSRM (FOSSGIS) est gratuit mais sans garantie et réservé à un usage modéré. Quand le trafic grandira, ajouter Valhalla (voir `docker-compose.yml`) sur un plan Render avec au moins 2 Go de RAM.

## 7. Couverture géographique : l'Afrique

Clarys couvre **le continent africain et ses îles** (Cap-Vert, Canaries, São Tomé, Madagascar, Comores, Seychelles, Maurice). Le contour est défini dans `apps/api/src/africa.js` (copie côté application : `apps/web/src/africa.ts`) et testé sur 42 villes, dont les cas limites (Tanger/Malaga, Djibouti/Aden, Port-Saïd/Tel-Aviv).

- Hors d'Afrique : carte voilée de gris, recherche, itinéraires et signalements refusés.
- La carte affiche le trafic et le bulletin **de la zone visible** (`/api/traffic?bbox=ouest,sud,est,nord`).
- **Libreville** : 12 points chauds estimés (vérifiés sur OSM) + données en direct. **Ailleurs en Afrique** : données en direct uniquement (usagers et GPS des conducteurs), aucune estimation inventée.

## 8. API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/traffic?bbox=` | Bouchons de la zone + bulletin |
| POST | `/api/reports` | `{lat, lng, level: 1-3}` : signaler un bouchon |
| POST | `/api/reports/:id/confirm` · `/clear` | Confirmer / déclarer dégagé |
| GET | `/api/geocode?q=` | Recherche de lieux (Grand Libreville) |
| POST | `/api/agent` | `{messages, ctx:{position, navigating, to, eta, radio, tz}}` → `{reply, actions[], steps[]}` (agent avec outils) |
| POST | `/api/assistant` | `{question, place, from?, tz}` → situation, tendance, conseil de départ, prévision |
| POST | `/api/route` | `{from:[lng,lat], to:[lng,lat]}` → 3 itinéraires classés |

## 9. Limites connues et suite

- Les 12 points chauds sont recalés sur OSM ; leur intensité horaire reste une estimation à affiner avec les données GPS réelles (`apps/api/src/hotspots.js`).
- La qualité du temps réel dépend du nombre d'usagers qui signalent. Prochaine étape conseillée : un groupe pilote (taxis, livreurs, flotte d'entreprise) et un envoi automatique de la vitesse GPS pour détecter les bouchons sans clic.
- Photon et Nominatim publics : usage modéré. À grande échelle, auto-héberger Photon (Docker) sur l'extrait Gabon.
- Déploiement public : ajouter HTTPS (Caddy ou Traefik) et un vrai anti-abus.

## Accueil, musique et trajets habituels

- **Écran d'accueil** : le logo Clarys s'affiche dès l'ouverture (avant même le chargement de l'appli) puis s'efface quand la carte est prête.
- **Musique** (bouton ♪) : radios en direct du Gabon et d'ailleurs (annuaire libre radio-browser.info, flux https uniquement), musiques du téléphone (lues localement, sans connexion), raccourcis vers Spotify, YouTube Music, Deezer, Boomplay, Audiomack, Apple Music. La musique baisse automatiquement quand Clarys parle ou écoute. Pendant le GPS, seul un bouton lecture/pause reste à l'écran.
- **Trajets habituels** : chaque trajet calculé ou lancé en GPS est retenu **sur le téléphone uniquement**. Selon le jour (semaine/week-end) et l'heure (± 1 h 30), Clarys propose « Rentrer à la maison ? », « Aller au travail ? », « Aller à Akanda ? »… dès qu'un trajet a été fait au moins 2 fois dans ce créneau. La maison et le travail sont reconnus automatiquement. Bouton « Oublier mes trajets ».

## Alertes avant départ

Clarys vous prévient **20 min avant vos départs habituels**, avec le trafic du moment : « Rentrer à la maison · Clarys — Bord de mer bouché : partez maintenant (38 min) ou après 19:00 (22 min, 16 min gagnées) ». Toucher l'alerte ouvre Clarys avec la destination prête.

- **Activation** : carte « Alertes avant départ » (visible dès qu'un trajet a été fait 2 fois au même créneau) → Activer → autoriser les notifications. Bouton **Tester** pour recevoir l'alerte tout de suite.
- **Confidentialité par construction** : les trajets restent sur le téléphone (localStorage + IndexedDB). Le serveur ne reçoit que des heures de réveil (« semaine 17:45 ») et l'adresse technique de notification. À l'heure dite il envoie un réveil **vide** ; le téléphone (service worker `sw.js`) retrouve le trajet, demande l'état du trafic (`/api/alert`, calcul ponctuel non conservé) et affiche l'alerte.
- **Application ouverte** : vérification chaque minute sur le téléphone, sans dépendre du serveur.
- **Application fermée** : Web Push (Android/Chrome, ordinateur ; iPhone : Clarys doit être ajouté à l'écran d'accueil, iOS 16.4+). Le serveur doit être éveillé : sur le plan gratuit Render (veille après 15 min sans visite), un appel externe régulier à `/api/push/tick` est nécessaire. Un réveil en retard de moins de 10 min part encore.
- **Optionnel, recommandé** : fixer les clés `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` dans Render (générées avec `npx web-push generate-vapid-keys`). Sans elles, de nouvelles clés sont créées à chaque redémarrage et les téléphones se réabonnent à leur prochaine ouverture de Clarys.

## Contacts et appels

- Bouton **Contacts** (en haut du panneau) : **importer tout le carnet** en une fois depuis le fichier .vcf exporté par le téléphone (iPhone iOS 16+ : Contacts → Listes → appui long sur « Tous les contacts » → Exporter ; Android : Contacts → Exporter), ou choisir des contacts dans le vrai carnet (Chrome Android). Saisie à la main en dernier recours. Recherche dans la liste dès 9 contacts. Si un nom demandé à la voix est inconnu, Clarys ouvre le carnet (Android) pour le choisir puis propose l'appel. « Appelle le 077 12 34 56 » marche aussi. Numéros gabonais convertis au format international (+241 + 8 chiffres ; anciens numéros 07→077, 06→066…).
- Pour chaque contact : **appel classique** (lien `tel:`, le composeur s'ouvre) et **WhatsApp** (lien `wa.me` : la conversation s'ouvre, puis on touche l'icône d'appel — WhatsApp ne permet pas à une autre appli de lancer l'appel directement).
- À la voix ou par écrit : « Clarys, appelle Maman », « appelle Paul sur WhatsApp », et pendant le GPS « préviens Maman que j'arrive » (message WhatsApp prêt avec l'heure d'arrivée). Clarys affiche un gros bouton vert à toucher : le téléphone exige un geste pour ouvrir le composeur.
- **Confidentialité** : les contacts restent sur le téléphone (localStorage), jamais envoyés au serveur.

> Une application installable (Android puis iPhone), capable de lire directement tout le carnet et d'appeler sans toucher de bouton, est prévue une fois Clarys terminé.

## Trafic réel TomTom (autres pays africains)

Couche « flow » TomTom (vert fluide → rouge bouché) sur les pays africains couverts par TomTom : Égypte, Kenya, Lesotho, Maroc, Mozambique, Nigeria, La Réunion, Afrique du Sud. Le Gabon n'est pas couvert par TomTom : Libreville reste sur les données Clarys.
- Activation : variable `TOMTOM_API_KEY` dans Render (compte gratuit sur developer.tomtom.com). Sans clé, la couche est simplement absente.
- **Itinéraires avec le trafic réel** : quand départ et arrivée sont dans un pays couvert, le trajet est calculé par TomTom (`traffic=true`, 2 alternatives, instructions en français) ; la durée inclut les bouchons du moment et chaque ralentissement est listé (« Ralentissement, +6 min (TomTom) »). Plafond `TOMTOM_ROUTE_CAP` (800 calculs/jour) puis repli automatique sur OSRM.
- La clé (`TOMTOM_API_KEY` ou `TOM_TOM_API_KEY`) reste sur le serveur (`/api/tt/{z}/{x}/{y}.png`), rien n'est demandé hors des pays couverts ni en dessous du zoom 6, cache 60 s, plafond `TOMTOM_DAILY_CAP` (6 000 tuiles/jour par défaut) pour rester dans le quota gratuit. État : `/api/tt/status`.

## Cagnotte Clarys (valeur de l'application)

Page propriétaire **/valeur** (clé `ADMIN_TOKEN`) : la valeur de Clarys grandit avec son usage.
- **Usage mesuré, anonyme** : ouvertures, utilisateurs actifs (jour / mois / total), itinéraires, trajets GPS, km guidés, bouchons signalés ou détectés, questions à Clarys, alertes, écoutes radio, appels. Un appareil = un identifiant aléatoire, haché avec un sel du jour : on compte combien, jamais qui. Aucune position, aucun trajet, aucun contact transmis.
- **Valeur indicative** = CA réel encaissé sur 12 mois × multiple + revenu potentiel annuel × multiple prudent. Le revenu potentiel vient d'hypothèses réglables (publicité par utilisateur actif, valeur des données par km, véhicules Clarys Flotte, salariés du pack entreprise). Les revenus réels se saisissent dans la page.
- **Stockage durable** : Upstash Redis (offre gratuite) via `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN` ; écritures regroupées toutes les 5 min. Sans Upstash, les compteurs repartent de zéro à chaque redéploiement.

## Lieux utiles sur la carte

Bouton **Lieux** (en haut de la carte) : stations-service (S), supermarchés et hypermarchés (M), hôtels (H), banques (B, avec mention « GAB sur place » si connue) et GAB (G). Choix mémorisé sur l'appareil ; affichage à partir du zoom quartier ; toucher un lieu ouvre sa fiche (marque, horaires, téléphone) et le bouton **Y aller**.
- Données OpenStreetMap via Overpass, par cases de ~5,5 km mises en cache 24 h côté serveur et partagées entre utilisateurs (`/api/poi?bbox=`). Un lieu absent d'OpenStreetMap n'apparaît pas : il peut être ajouté sur openstreetmap.org.
