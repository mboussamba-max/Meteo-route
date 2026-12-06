// Clarys — © 2026 IDEAL Consulting. Application Android native (Capacitor).
// L'appli charge Clarys en ligne : chaque mise à jour du site arrive dans l'appli sans repasser par le Play Store.
import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.idealconsulting.clarys',
  appName: 'Clarys',
  webDir: 'dist',
  server: {
    url: 'https://meteo-route.onrender.com',
    errorPath: 'offline.html',
    androidScheme: 'https',
  },
  android: { allowMixedContent: false, captureInput: true },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#0b6e4f', showSpinner: true, androidSpinnerStyle: 'small', spinnerColor: '#ffffff' },
    StatusBar: { overlaysWebView: false, backgroundColor: '#0b6e4f', style: 'DARK' },
  },
}
export default config
