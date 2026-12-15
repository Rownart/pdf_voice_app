# Liseuse Vocale PDF — version mobile (React Native / Expo)

Version Android et iOS de [pdf_voice_reader](https://github.com/Rownart/pdf_voice_reader) :
ouvrez un livre PDF et écoutez-le paragraphe par paragraphe, avec reprise automatique là où vous vous étiez arrêté.

## Démarrage rapide (sans compiler)

```bash
npm install
npx expo start
```

Scannez le QR code avec l'application **Expo Go** (Android ou iOS). Le téléphone et l'ordinateur doivent être sur le même réseau.

Pour générer un APK installable :

```bash
npx eas-cli build -p android --profile preview   # compte Expo gratuit requis
# ou, avec Android Studio installé :
npx expo run:android
```

Avant de publier l'appli, changez `com.example.pdfvoicereader` dans `app.json` (`android.package` et `ios.bundleIdentifier`).

## Correspondance avec la version bureau

| Version bureau (Python) | Version mobile |
|---|---|
| `pdf_reader.py` (PyMuPDF) | `src/pdfScript.ts` : même logique, exécutée avec pdf.js dans une WebView cachée (`src/PdfExtractor.tsx`) |
| `audio_engine.py` (edge-tts + mpg123) | `src/audioEngine.ts` : voix du téléphone via `expo-speech` |
| `controller.py` | `src/useReader.ts` (hook React) |
| `interface.py` (Tkinter) | `App.tsx` |
| `reader_progression.json` | `src/storage.ts` (AsyncStorage, même schéma JSON) |

Repris à l'identique : fusion des paragraphes coupés par un saut de ligne ou de page, mots coupés par un tiret, filtre d'en-tête (50 pt), page de départ, PDF protégés par mot de passe, boutons Préc./Lire/Pause/Arrêter/Suiv., vitesses de −10 % à +20 %, sauvegarde de la progression après chaque paragraphe.

## Différences et limites

- **Voix** : les voix neurales Microsoft Edge (`edge-tts`) ne sont pas portées. Leur service non officiel exige un jeton `Sec-MS-GEC` qui change régulièrement. La version mobile utilise les voix françaises installées sur le téléphone ; les meilleures sont marquées ★ (sous Android : Paramètres › Synthèse vocale pour en installer d'autres).
- **Pause sous Android** : le système ne sait pas mettre en pause. L'appli arrête la voix et, à la reprise, relit le morceau en cours (500 caractères au plus).
- **Écran** : il reste allumé pendant la lecture. La lecture en arrière-plan n'est pas garantie avec la synthèse vocale système.
- **Internet** : pdf.js est chargé depuis cdnjs.cloudflare.com au lancement. Il faut donc une connexion, au moins la première fois.
- **Clé de progression** : nom du fichier + taille (le chemin change à chaque import sur mobile).
- **Extraction** : l'écart avec PyMuPDF est faible mais possible sur des mises en page complexes (colonnes, notes de bas de page). L'option `splitOnIndent` de `pdfScript.ts` coupe aussi les paragraphes sur l'indentation de première ligne.

## Licence

Œuvre dérivée de pdf_voice_reader, sous licence **CC BY-NC 4.0** (voir `LICENSE`) : attribution à l'auteur d'origine, usage non commercial uniquement.
