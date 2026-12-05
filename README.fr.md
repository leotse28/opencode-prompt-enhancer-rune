# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | [简体中文](README.zh.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | **Français**

Plugin pour OpenCode **Rune** (le client de bureau natif en Rust) : transforme un brouillon approximatif du composer de la session en un prompt plus clair et exécutable avec le **modèle courant**.

C'est un portage JavaScript du plugin de bureau Electron
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
vers le système de plugins de bureau de Rune. Il utilise les API de brouillon du composer ajoutées dans le contrat de plugin 1.14 (`Composer:Text` / `Composer:SetText`) et cible le contrat **1.15**.

## Captures d'écran

**1. Activer le plugin** — la première fois que Rune découvre le plugin (ou après modification de ses fichiers), il demande une confirmation de confiance. Cliquez sur **Enable** :

![Activer le plugin](docs/images/trust-dialog.png)

**2. Écrire un brouillon** — saisissez un brouillon approximatif dans le composer de la session. Les pastilles **Enhance**, **Enhance 2** et **Undo** apparaissent au-dessus :

![Brouillon et pastilles](docs/images/composer-pills.png)

**3. Améliorer** — cliquez sur **Enhance** (ou exécutez `/enhance`). Le brouillon est réécrit sur place en prompt structuré, et un toast de succès propose **Undo** :

![Amélioré](docs/images/enhanced.png)

**4. Annuler** — cliquez sur **Undo** (ou le bouton du toast, ou `/enhance-undo`) pour restaurer le brouillon d'origine :

![Annuler](docs/images/undo.png)

## Fonctionnalités

- **Deux styles de réécriture** :
  - **Enhance** (`/enhance`, la pastille **Enhance**) : le brouillon devient un prompt en quatre sections — `## Goal` / `## Context` / `## Constraints` / `## Output Requirements`.
  - **Enhance 2** (`/enhance2`, la pastille **Enhance 2**) : le brouillon devient un prompt guidé — `## Goal` / `## Context` / `## Done Looks Like` / `## Avoid` / `## Check Your Work` — terminé par une instruction demandant à l'agent cible de poser jusqu'à cinq questions de clarification avant de commencer.
- **Modèle courant** : la réécriture utilise le modèle sélectionné dans le composer, variante comprise. Au premier usage, pendant le chargement des catalogues de modèles, le plugin attend puis réessaie une requête rejetée au lieu d'échouer.
- **Remplacement automatique** : le résultat est écrit directement dans le composer — aucun aperçu ni dialogue de confirmation. Un regret ? Utilisez **Undo** dans le toast, la pastille **Undo** ou `/enhance-undo` (la plus récente par session).
- **Liaison à la session** : une exécution est liée à la session où elle a commencé. Si vous changez de session pendant qu'elle tourne, le résultat est retenu et livré à votre retour dans la session d'origine ; il n'est jamais écrit dans le brouillon d'une autre session.
- **Contrôle de la langue** : `/enhance-lang auto|zh|en` choisit la langue du prompt réécrit — `auto` suit la langue dominante du brouillon (par défaut), `zh` force le chinois simplifié, `en` force l'anglais. Le choix est conservé.
- **Rapport d'erreur** : les échecs affichent la cause concrète — erreurs serveur telles quelles, erreurs de connexion (délais, réinitialisations, échecs DNS) expliquées en langage clair avec l'erreur brute conservée en détail.
- Brouillon vide → toast d'aide (pas une erreur) ; aucun modèle courant ou résultat vide → toast, brouillon intact. Les deux commandes sont désactivées pendant la génération.
- **N'envoie jamais automatiquement** — l'envoi vous revient.

## Prérequis

- Client de bureau OpenCode **Rune** avec le contrat de plugin **1.15** (les API de brouillon du composer exigent 1.14 ou plus).
- Le serveur OpenCode doit exposer `POST /api/experimental/generate/text`.

## Installation

### Option 1 : dossier de plugins utilisateur (recommandé)

Copiez ce dossier dans le répertoire de plugins utilisateur de Rune :

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

Sous Windows, le chemin complet est généralement :

```text
C:\Users\<you>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

Redémarrez Rune. Le premier lancement affiche une demande de confiance unique pour un plugin tiers ; choisissez **Enable**. Le plugin apparaît ensuite dans Settings → Plugins.

> Remarque : le répertoire de données de bureau de Rune est `%APPDATA%\rune-opencode`. Ce n'est pas celui du CLI OpenCode (`~/.local/share/opencode`).

### Option 2 : dossier de développement

Lancez Rune avec `--plugin-dir` pointant vers ce dossier. Les plugins de développement se chargent sans demande de confiance :

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

Ajoutez `--plugin-hot` pour recharger à l'enregistrement.

## Fonctionnement

Le plugin est une seule window half JavaScript (`init.js`) plus deux catalogues de messages. Sur **Enhance** / **Enhance 2** :

1. `Composer:Text()` lit le brouillon ; vide → toast d'aide.
2. `Composer:Model()` résout le modèle courant (id, provider, variante) ; pendant le chargement des catalogues le plugin attend, et le modèle de l'enregistrement de session sert de repli validé.
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` réécrit le brouillon avec un prompt structuré fixe pour le style choisi. Rune renvoie la charge utile enveloppée en `{ data = { text } }` ; le plugin accepte aussi une réponse `{ text }` nue. Une réponse « Model not found » est réessayée quelques fois pendant que le catalogue du serveur se stabilise.
4. Un garde de session compare la session routée avant et après l'appel. Si elle a changé, le résultat est retenu et livré au retour via `Sessions.RoutedChanged`.
5. `Composer:SetText()` réécrit le résultat ; l'écriture est confirmée avant le toast de succès, et le toast propose **Undo**, qui restaure l'original sauvegardé via `Composer:SetText()` à nouveau.

Voir [docs/MIGRATION.md](docs/MIGRATION.md) pour la correspondance complète des API Electron → Rune et la conception de la livraison entre sessions.

## Licence

MIT — voir [LICENSE](LICENSE).