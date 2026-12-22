# Claude Code Better HUD

[English](README.md) · **Français**

Un bandeau au-dessus de la zone de saisie de Claude Code, pour savoir d'un coup d'œil où vous en êtes.

Auteur : **Fargus**

![Le bandeau Better HUD dans l'app de bureau : les tâches, le travail en arrière-plan et les limites 5h et Semaine](docs/bandeau.png)

## Ce qu'il affiche

- **Session** : le coût de la session en dollars, le coût de la journée (toutes vos sessions du jour, quand il diffère : `jour $8.40`) et le remplissage de la fenêtre de contexte (par exemple `78k/200k`). Cliquez sur **S ▸** pour voir ce qui remplit la fenêtre, catégorie par catégorie (messages, prompt système, outils, mémoire…), l'espace libre et le seuil de compactage ; au-delà de 70 %, le bandeau conseille un `/compact`.
- **5h** et **Semaine** : la part utilisée de la limite sur 5 heures et de la limite hebdomadaire, avec une barre colorée (vert, jaune, orange puis rouge). À partir de 80 %, le pourcentage passe lui aussi à l'orange, puis au rouge à 90 %. Cliquez sur **5h ▸** ou **Semaine ▸** pour le détail : la part utilisée, le temps écoulé, l'heure exacte de la remise à zéro et la prévision ; pour 5h, la courbe des 5 dernières heures en grand.
- **⚠ Prévision** : au rythme tenu depuis le début de la période, si la limite doit atteindre 100 % avant sa remise à zéro, la puce affiche ⚠ et le temps restant (`⚠ 1h20`). Sinon, rien ne s'affiche : le détail dit alors où vous en serez à la remise à zéro (`62 % à la remise à zéro : ça tient`).
- **Plafond** : la part utilisée du plafond de dépenses, quand votre compte passe par une passerelle qui en fixe un.
- **◆ Modèle** : le modèle de la conversation et son effort (`Opus 5.5 · high`).
- **Rythme** : votre rythme de consommation. Il compare la part de la période déjà écoulée à la part du quota déjà utilisée. Positif (vert), vous avez de la marge ; négatif (jaune ou rouge), vous consommez plus vite que le temps ne passe. Il s'affiche en points entiers (`+53%`).
- **Remise à zéro** : le temps restant avant la réinitialisation de chaque limite, précédé de ↻ (`↻ 45m`, `↻ 4h`, `↻ 2j`). Une limite déjà réinitialisée s'affiche à 0 %, même avant la demande suivante.
- **⏱ Chrono** : pendant que Claude travaille, le temps écoulé du tour (`1m12s`). Ensuite, le temps du dernier tour, ses tokens en entrée et en sortie (`41k→3k`) et la part lue depuis le cache.
- **Alertes** : une notification quand la limite de 5 heures, la limite hebdomadaire ou le plafond passe 80 %, puis 90 %, quand elle est remise à zéro, et la première fois que la prévision annonce 100 % avant la remise à zéro (à partir de 25 % utilisés).
- **Fin des travaux** : une notification quand un travail en arrière-plan d'une minute ou plus se termine (`Terminé : Lancer les tests (12m)`).
- **Notifications** : le bandeau dessine lui-même ses notifications, juste au-dessus de ses lignes, empilées de la plus ancienne à la plus récente (quatre au plus). Chacune a une icône de sa couleur (⚠ alerte, ↗ prévision, ✓ fin d'un travail), arrive en glissant, reste 20 secondes puis s'efface en fondu. Dans le terminal, elles s'affichent en lignes, sans animation.
- **Son d'attente** : un son de sonar quand Claude attend votre réponse pour continuer : une autorisation à donner, une question à choix, un plan à approuver, un connecteur qui demande des informations. Il ne sonne pas à la fin de chaque réponse. Deux demandes à moins de 2 secondes d'intervalle ne sonnent qu'une fois. Il arrive 3 secondes après la demande, pour ne pas couvrir le son de la bannière Windows, et se tait si vous avez déjà répondu à la question. Sous Windows, c'est le lecteur de Windows qui le joue, dans l'app de bureau comme dans le terminal ; sous Linux, dans un terminal, il ne joue rien.
- **⚡ Chargés** : pendant 15 secondes, une ligne tout en haut nomme le skill, l'agent de plugin ou le connecteur (MCP) qui vient de servir, ou les outils que Claude vient de charger, avec le plugin d'où ils viennent. Elle se cache seule 15 secondes après le dernier usage, en fondu.
- **⚠ Permission** : quand une fenêtre de permission attend votre réponse, une ligne en haut le dit. Elle s'en va quand vous refusez ou, si vous autorisez, quand l'action est terminée : Claude Code ne signale pas aux mods le moment où vous cliquez.
- **✖ Erreur** : un outil qui échoue s'affiche 15 secondes sur la ligne Chargés, avec le début du message d'erreur.
- **Tâches** : l'avancement en % de la liste de tâches en cours (TodoWrite, TaskCreate/TaskUpdate, ou la liste de l'app de bureau). En texte entier, les tâches s'empilent une par ligne : ✓ faite, ▸ en cours, ○ à venir.
- **Arrière-plan** : l'avancement en % du travail en cours (sous-agents, commandes Bash ou PowerShell, y compris celles lancées par les agents d'un workflow et celles qui ne produisent aucune sortie, moniteurs, workflows), avec le nombre de tâches en cours. En texte entier, chaque travail en cours a sa ligne, avec, à droite de son ■, le temps qu'il tourne depuis (`45s`, puis `4m`), mis à jour chaque seconde ; un travail terminé disparaît de la liste. Cliquez sur un sous-agent pour afficher sa conversation, ou sur **■** pour arrêter un travail.

Une ligne qui s'en va ne disparaît pas d'un coup : elle s'estompe lentement, en fondu sur 3,5 secondes (ses couleurs pâlissent en cinq paliers jusqu'aux teintes les plus atténuées du thème, et les barres deviennent transparentes, puis la ligne s'efface). C'est le cas de la ligne Chargés, et des lignes Tâches et Arrière-plan : une fois tout leur travail fini, elles s'en vont seules 15 secondes plus tard (ou dès une nouvelle demande). Après un `/clear`, le bandeau repart vide.

## Le design

- **Repère du temps** : sur les barres 5h et Semaine, un trait fin montre la part de la période déjà écoulée. Si le remplissage dépasse le trait, vous consommez plus vite que le temps ne passe.
- **Seuil de compactage** : sur la pastille du contexte, un trait jaune marque l'endroit où la conversation sera compactée.
- **Cadres d'alerte** : le cadre d'une limite passe à l'orange à 80 %, au rouge à 90 %.
- **Trois zones** : l'argent et le contexte, puis les limites, puis le tour (modèle et chrono), séparés par un trait fin.
- **Fondus** : les lignes Chargés, Erreur et Permission apparaissent en fondu, comme elles disparaissent.
- **⏱ qui respire** : pendant que Claude travaille, l'icône du chrono s'atténue et se ravive chaque seconde.
- **Barres qui glissent** : une barre Tâches ou Arrière-plan avance vers sa nouvelle valeur en quelques pas, sans sauter.
- **Dégradés** : dans l'app de bureau, les barres des limites passent du vert à leur couleur.
- **Pastilles** : dans l'app de bureau, chaque élément de la ligne Chargés a sa pastille, colorée selon son type (skill en bleu, agent en violet, connecteur en turquoise, outil en gris, erreur en rouge).
- **Courbe** : à côté de 5h, une petite courbe de la limite sur les 5 dernières heures (option `Courbe`, ou `showSparkline` dans `/config`, masquée par défaut).
- **Styles** : Standard (puces encadrées), Minimal (texte seul, sans cadres ni dégradés) ou Néon (couleurs vives, cadres colorés), au bouton **Style** du panneau ⚙ ou avec `/hud style neon`.
- **Couleurs du thème** : le texte du bandeau prend les couleurs du thème de Claude Code (succès, avertissement, erreur…) au lieu de sa palette. Les barres de l'app de bureau gardent la leur.

Les barres sont élastiques : moins il y a d'éléments affichés, plus elles s'allongent pour occuper la ligne ; plus il y en a, plus elles raccourcissent.

Le mod écrit aussi les limites lues dans `~/.claude/scripts/statusline/data/usage-limits-cache.json`, pour qu'un script de barre d'état puisse les réutiliser sans interroger l'API.

## Réglages

Cliquez sur **⚙** au bout du bandeau : les options s'affichent en grille, une ligne par groupe, cinq options au plus par ligne, alignées en colonnes.

| Groupe | Options |
| --- | --- |
| Limites | 5h · Semaine · Plafond · Alertes |
| Détails | Barres · Rythme · Remise à zéro · Courbe · Prévision |
| Session | Coût · Jour · Modèle · Chrono |
| Activité | Tâches · Texte entier · Chargés · Erreurs · Fin des travaux |
| Apparence | Style · Couleurs du thème · Son d'attente · Langue |
| Général | Par défaut · Tester les notifications |

Dans l'app de bureau, une option affichée est un bouton plein, une option masquée un bouton grisé. Dans le terminal, ✓ veut dire affiché, · masqué. Une option sans effet pour le moment est marquée ◌ et grisée : par exemple Barres, Rythme et Remise à zéro quand 5h et Semaine sont tous deux masqués, Courbe sans 5h, Jour sans Coût, Texte entier et Fin des travaux sans Tâches. Elle reste cliquable.

La dernière ligne du panneau, **Général**, regroupe deux actions : **Par défaut** remet chaque option à sa valeur par défaut, et **Tester les notifications** fait entendre le son d'attente et affiche un exemple de chaque notification, à quelques secondes d'intervalle : une alerte de limite, une prévision et la fin d'un travail.

Le choix s'applique tout de suite et reste enregistré d'une session à l'autre. Une option changée dans `/config` s'applique aussi tout de suite, et l'emporte sur le choix fait au ⚙ pour cette option. Dans l'ordre, la dernière qui parle gagne : la valeur par défaut, `/config` au début de la session, ses changements depuis, puis le ⚙ et `/hud`.

### La langue

Le bandeau suit la langue du système : français sur un système en français, anglais partout ailleurs. Pour en choisir une, utilisez le bouton **Langue** du panneau ⚙ ou `/hud langue fr`.

### La commande /hud

| Commande | Effet |
| --- | --- |
| `/hud` | Masque ou réaffiche le bandeau |
| `/hud on`, `/hud off` | L'affiche ou le masque |
| `/hud <option> on` ou `off` | Affiche ou masque une option, par exemple `/hud chrono off` ou `/hud semaine on` |
| `/hud style [standard\|minimal\|neon]` | Change de style (sans nom : le suivant) |
| `/hud langue [auto\|en\|fr]` | Change de langue (sans nom : la suivante) |
| `/hud list` | L'état de chaque option, groupe par groupe |
| `/hud défaut` | Remet chaque option du ⚙ à sa valeur par défaut |

`/hud` reconnaît les noms des options en français comme en anglais (`semaine` ou `week`), quelle que soit la langue du bandeau, et les clés de `/config` (`showWeek`).

### Dans /config

Les mêmes options existent dans `/config` ou dans `~/.claude/settings.json`, sous `pluginConfigs`. Leurs titres y sont en anglais et commencent par leur groupe (`Limits · Week`). Le groupe **Avancé** n'existe que là : les libellés des puces et l'intervalle de relecture.

| Groupe | Option | Type | Par défaut | Rôle |
| --- | --- | --- | --- | --- |
| Limites | `showFiveHour` | booléen | `true` | 5h : la limite de 5 heures |
| Limites | `showWeek` | booléen | `true` | Semaine : la limite hebdomadaire |
| Limites | `showSpend` | booléen | `true` | Plafond : le plafond de dépenses, s'il existe |
| Limites | `limitAlerts` | booléen | `true` | Alertes : une notification à 80 % et 90 %, et à la remise à zéro |
| Détails | `showBars` | booléen | `true` | Barres : les barres dans les puces 5h et Semaine |
| Détails | `showPace` | booléen | `false` | Rythme : le rythme de consommation (+/-) |
| Détails | `showReset` | booléen | `true` | Remise à zéro : le temps avant que chaque limite reparte à zéro |
| Détails | `showSparkline` | booléen | `false` | Courbe : la limite de 5 heures sur les 5 dernières heures |
| Détails | `showForecast` | booléen | `true` | Prévision : ⚠ et le temps restant quand une limite atteindra 100 % avant sa remise à zéro |
| Session | `showSession` | booléen | `false` | Coût : le coût de la session et le contexte |
| Session | `showDaily` | booléen | `false` | Jour : le coût de la journée, toutes sessions confondues |
| Session | `showModel` | booléen | `false` | Modèle : le modèle et l'effort |
| Session | `showTurn` | booléen | `false` | Chrono : le temps du tour en cours, puis les chiffres du dernier tour |
| Activité | `showProgress` | booléen | `true` | Tâches : les lignes Tâches et Arrière-plan |
| Activité | `fullLabels` | booléen | `true` | Texte entier : les tâches et le travail en arrière-plan empilés, un par ligne. Désactivé : version courte, coupée à 40 caractères |
| Activité | `showLoaded` | booléen | `true` | Chargés : pendant 15 s, les skills, agents de plugin, connecteurs et outils chargés |
| Activité | `showIssues` | booléen | `true` | Erreurs : les erreurs d'outils et les permissions en attente |
| Activité | `jobAlerts` | booléen | `true` | Fin des travaux : une notification quand un travail d'une minute ou plus se termine |
| Apparence | `style` | texte | `standard` | Style : `standard`, `minimal` ou `neon` |
| Apparence | `themeColors` | booléen | `true` | Couleurs du thème : le texte dans les couleurs du thème |
| Apparence | `waitSound` | booléen | `true` | Son d'attente : un son quand Claude attend votre réponse pour continuer |
| Apparence | `language` | texte | `auto` | Langue : `auto`, `en` ou `fr` |
| Avancé | `sessionLabel` | texte | `S` | Libellé de la puce du coût |
| Avancé | `fiveHourLabel` | texte | `5h` | Libellé de la puce 5 heures |
| Avancé | `weekLabel` | texte |  | Libellé de la puce hebdomadaire ; vide : `Semaine` ou `Week`, selon la langue |
| Avancé | `refreshSeconds` | nombre | `30` | Intervalle de relecture de la consommation (5 s minimum) |

Pour qui modifie le mod : les options sont décrites une seule fois, dans la table `OPTIONS` de `hooks/register.tsx`. `node scripts/check-options.mjs` vérifie que `plugin.json` en reprend les clés, l'ordre, les valeurs par défaut et les titres, et que ce tableau, comme celui du README anglais, en donne les bonnes valeurs.

Exemple :

```json
{
  "pluginConfigs": {
    "better-hud@inline": {
      "options": { "showPace": false, "weekLabel": "Sem." }
    }
  }
}
```

## Installation

Il faut Claude Code avec les mods activés : le terminal et l'app de bureau dessinent le bandeau (l'extension VS Code ne l'affiche pas). Rien d'autre n'est à installer.

À l'invite d'une session Claude Code dans le terminal :

```
/plugin install better-hud --marketplace DevLan-Fargus/Claude-Code-Better-Hud
```

Répondez `y` pour ajouter la marketplace, puis choisissez la portée (vous seul, ou le projet).

Depuis un shell :

```
claude plugin install better-hud --marketplace DevLan-Fargus/Claude-Code-Better-Hud
```

Dans l'app de bureau, où `/plugin` ne fonctionne pas : cliquez sur **+** à côté de la zone de saisie, puis **Plugins**, **Add marketplace** avec `DevLan-Fargus/Claude-Code-Better-Hud`, puis **Add plugin**.

### Installation manuelle, depuis un dossier

1. Copiez le dossier `better-hud` dans `~/.claude/mods/better-hud`.
2. Dans `~/.claude/settings.json`, déclarez-le dans le bloc `env` :

   ```json
   {
     "env": {
       "CLAUDE_CODE_ENABLE_FUNCTION_HOOKS": "1",
       "CLAUDE_CODE_PLUGIN_DIRS": "C:\\Users\\<vous>\\.claude\\mods\\better-hud"
     }
   }
   ```

3. Ouvrez une nouvelle session : le bandeau apparaît au-dessus de la zone de saisie.

## Vérifier le mod

```
claude plugin validate <dossier du mod>
claude plugin test <dossier du mod>
```
