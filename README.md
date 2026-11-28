# Météo-Route

**Le bulletin trafic de Libreville.** Vous dites où vous allez : Météo-Route calcule le trajet le plus rapide en contournant les embouteillages et affiche les points chauds en rouge sur la carte.

© 2026 IDEAL Consulting · Libreville, Gabon. Tous droits réservés.

---

## 1. Le constat de départ

| Source | Trafic temps réel au Gabon ? | Gratuit ? |
|---|---|---|
| TomTom Traffic | **Non** (routage seulement, pas de trafic Gabon) | Offre gratuite limitée |
| Google Maps (couche trafic) | Partiel | **Non** (API payante) |
| Waze | Oui, quand il y a des utilisateurs | **Non** (pas d'API publique) |
| OpenStreetMap + Valhalla/OSRM | Pas de trafic | **Oui**, sans limite si auto-hébergé |

Aucun service gratuit ne fournit le trafic de Libreville en temps réel. Météo-Route le **produit** donc lui-même, à partir de deux sources :

1. **Les signalements des usagers** (le temps réel) : un bouton « Dense / Bouchon / Bloqué ». Chaque signalement reste 45 min, les autres usagers peuvent le confirmer ou dire « c'est dégagé ».
2. **Un socle de 14 points chauds connus** (Mont-Bouët, Nzeng-Ayong, PK5/8/12, Rio, IAI, Owendo…), dont l'intensité est estimée selon l'heure et le jour (pointes 6h30–9h, 12h–14h30, 16h30–19h30).

Un signalement en direct remplace toujours l'estimation du point chaud voisin.

## 2. Comment le trajet est choisi

1. Valhalla (moteur open source, carte OSM du Gabon) calcule l'itinéraire normal et 2 alternatives.
2. Il recalcule un itinéraire en **excluant** les zones « Bouchon » et « Bloqué ».
3. Chaque candidat reçoit un retard par point chaud traversé (Dense +3 min, Bouchon +8 min, Bloqué +15 min).
4. Le plus rapide **avec trafic** est recommandé, avec le temps gagné. Le calcul se refait automatiquement toutes les 2 minutes.

## 3. Stack

| Couche | Choix | Pourquoi |
|---|---|---|
| Front | React 19 + Vite 8 + TypeScript | Votre stack habituelle |
| Carte | MapLibre GL 6 + tuiles **OpenFreeMap** | Carte vectorielle, gratuite, sans clé |
| Routage | **Valhalla** auto-hébergé (Docker) | Gratuit, sait exclure des zones |
| Recherche d'adresses | Repères locaux + Nominatim (OSM) | Gratuit |
| API | Node 24 + Hono + SQLite intégré (`node:sqlite`) | Léger, aucune base externe |

## 4. Lancer

```bash
docker compose up -d --build
# → http://localhost:8080
```

Au premier démarrage, Valhalla télécharge la carte OSM du Gabon (quelques dizaines de Mo) et construit ses tuiles : comptez 5 à 15 minutes avant que les itinéraires répondent (`docker compose logs -f valhalla`).

**Développement sans Docker :**

```bash
cd apps/api && npm i && ROUTER_ENGINE=osrm npm run dev   # repli sur OSRM public
cd apps/web && npm i && npm run dev                       # http://localhost:5173
cd apps/api && npm test                                   # 6 tests
```

## 5. API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/traffic` | Points chauds en cours + bulletin |
| POST | `/api/reports` | `{lat, lng, level: 1-3}` : signaler un bouchon |
| POST | `/api/reports/:id/confirm` · `/clear` | Confirmer / déclarer dégagé |
| GET | `/api/geocode?q=` | Recherche de lieux (Grand Libreville) |
| POST | `/api/route` | `{from:[lng,lat], to:[lng,lat]}` → 3 itinéraires classés |

## 6. Limites connues et suite

- **Les positions des 14 points chauds sont indicatives** : à calibrer sur le terrain (fichier `apps/api/src/hotspots.js`).
- La qualité du temps réel dépend du nombre d'usagers qui signalent. Prochaine étape conseillée : un groupe pilote (taxis, livreurs, flotte d'entreprise) et un envoi automatique de la vitesse GPS pour détecter les bouchons sans clic.
- Nominatim public : 1 requête/s maximum. Au-delà, auto-héberger Nominatim ou Photon.
- Déploiement public : ajouter HTTPS (Caddy ou Traefik) et un vrai anti-abus.
