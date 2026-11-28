// Météo-Route — © 2026 IDEAL Consulting. Demande d'activation de la position.
export type LocState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable'

type Props = { state: LocState; busy: boolean; reason: 'start' | 'gps'; onAllow: () => void; onLater: () => void }

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)

export function LocationGate({ state, busy, reason, onAllow, onLater }: Props) {
  const denied = state === 'denied'
  return (
    <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <div className="gate-card">
        <svg viewBox="0 0 64 64" className="gate-pin" aria-hidden="true">
          <circle cx="32" cy="32" r="30" fill="#0b6e4f" opacity=".12" />
          <path d="M32 12c-8 0-14 6-14 14 0 11 14 26 14 26s14-15 14-26c0-8-6-14-14-14z" fill="#0b6e4f" />
          <circle cx="32" cy="26" r="5.5" fill="#fff" />
        </svg>
        <h2 id="gate-title">{denied ? 'La position est bloquée' : 'Activez votre position'}</h2>

        {state === 'unavailable' ? (
          <p>Cet appareil ou ce navigateur ne fournit pas la position. Saisissez votre départ à la main.</p>
        ) : denied ? (
          <>
            <p>Météo-Route en a besoin pour {reason === 'gps' ? 'vous guider' : 'partir de là où vous êtes'}. Pour la réactiver :</p>
            <ol>
              {isIOS ? (
                <>
                  <li>Ouvrez <b>Réglages › Confidentialité › Service de localisation</b> et vérifiez qu'il est activé pour votre navigateur.</li>
                  <li>Dans Safari, touchez <b>aA</b> dans la barre d'adresse › <b>Réglages du site web</b> › <b>Position</b> › <b>Autoriser</b>.</li>
                </>
              ) : (
                <>
                  <li>Touchez le <b>cadenas</b> (ou l'icône de réglages) à gauche de l'adresse du site.</li>
                  <li>Ouvrez <b>Autorisations</b> › <b>Position</b> › <b>Autoriser</b>.</li>
                </>
              )}
              <li>Vérifiez que la <b>localisation du téléphone</b> est allumée, puis rechargez la page.</li>
            </ol>
          </>
        ) : (
          <p>
            {reason === 'gps' ? 'Le guidage GPS suit votre position en direct.' : 'Votre trajet partira automatiquement de là où vous êtes.'}{' '}
            Votre position reste sur votre téléphone : seul un bouchon détecté est partagé, jamais votre trajet.
          </p>
        )}

        <div className="gate-actions">
          {denied ? (
            <button className="primary" onClick={() => location.reload()}>J'ai réactivé, recharger</button>
          ) : state !== 'unavailable' && (
            <button className="primary" onClick={onAllow} disabled={busy}>{busy ? 'Recherche du signal…' : 'Activer ma position'}</button>
          )}
          <button className="ghost-text" onClick={onLater}>{reason === 'gps' ? 'Annuler' : 'Plus tard'}</button>
        </div>
      </div>
    </div>
  )
}
