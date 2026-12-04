# Claude Code Better HUD

Un bandeau au-dessus de la zone de saisie de Claude Code, pour savoir d'un coup d'œil où vous en êtes.

Auteur : **Fargus**

![Le bandeau Better HUD dans l'app de bureau, avec la rangée de réglages ⚙ ouverte](docs/bandeau.png)

## Ce qu'il affiche

- **Session** : le coût de la session en dollars et le remplissage de la fenêtre de contexte (par exemple `78k/200k`).
- **5h** et **Week** : la part utilisée de la limite sur 5 heures et de la limite hebdomadaire, avec une barre colorée (vert, jaune, orange puis rouge).
- **Pace** : votre rythme de consommation. Il compare la part de la période déjà écoulée à la part du quota déjà utilisée. Positif (vert), vous avez de la marge ; négatif (jaune ou rouge), vous consommez plus vite que le temps ne passe.
- **Reset** : le temps restant avant la réinitialisation de chaque limite (`45m`, `4h`, `2j`). Une limite déjà réinitialisée s'affiche à 0 %, même avant la demande suivante.
- **⏱ Chrono** : pendant que Claude travaille, le temps écoulé du tour (`1m12s`). Ensuite, le temps du dernier tour, ses tokens en entrée et en sortie (`41k→3k`) et la part lue depuis le cache.
- **Alertes** : une notification quand la limite de 5 heures ou la limite hebdomadaire passe 80 %, puis 90 %, et quand elle est remise à zéro.
- **⚡ Chargés** : pendant 15 secondes, une ligne tout en haut nomme le skill, l'agent de plugin ou le connecteur (MCP) qui vient de servir, ou les outils que Claude vient de charger, avec le plugin d'où ils viennent. Elle se cache seule 15 secondes après le dernier usage, en fondu.
- **Tâches** : l'avancement en % de la liste de tâches en cours (TodoWrite, TaskCreate/TaskUpdate, ou la liste de l'app de bureau), avec la tâche en cours.
- **Arrière-plan** : l'avancement en % du travail lancé en fond (sous-agents, commandes Bash ou PowerShell en arrière-plan, moniteurs, workflows), avec le nombre de tâches en cours.

Une ligne qui s'en va ne disparaît pas d'un coup : elle s'estompe lentement, en fondu sur 3,5 secondes (ses couleurs pâlissent en cinq paliers jusqu'aux teintes les plus atténuées du thème, et les barres deviennent transparentes, puis la ligne s'efface). C'est le cas de la ligne Chargés, et des lignes Tâches et Arrière-plan quand une nouvelle demande les remet à zéro. Après un `/clear`, le bandeau repart vide.

Les barres sont élastiques : moins il y a d'éléments affichés, plus elles s'allongent pour occuper la ligne ; plus il y en a, plus elles raccourcissent.

Le mod écrit aussi les limites lues dans `~/.claude/scripts/statusline/data/usage-limits-cache.json`, pour qu'un script de barre d'état puisse les réutiliser sans interroger l'API.

## Réglages

Cliquez sur **⚙** au bout du bandeau : une rangée de boutons permet d'afficher ou de masquer Session, 5h, Week, Barres, Pace, Reset et Tâches, de passer en texte entier ou court, et d'afficher ou non la ligne Chargés, le chrono et les alertes. Le choix s'applique tout de suite et reste enregistré d'une session à l'autre.

Les mêmes options existent dans `/config` ou dans `~/.claude/settings.json`, sous `pluginConfigs` :

| Option | Type | Par défaut | Rôle |
| --- | --- | --- | --- |
| `showSession` | booléen | `true` | Affiche le bloc Session (coût et contexte) |
| `showFiveHour` | booléen | `true` | Affiche la limite de 5 heures |
| `showWeek` | booléen | `true` | Affiche la limite hebdomadaire |
| `showBars` | booléen | `true` | Dessine les barres dans les blocs |
| `showPace` | booléen | `true` | Affiche le rythme (Pace) |
| `showReset` | booléen | `true` | Affiche le temps avant réinitialisation |
| `showProgress` | booléen | `true` | Affiche les lignes Tâches et Arrière-plan |
| `fullLabels` | booléen | `true` | Texte entier : la tâche en cours et tout le travail en arrière-plan, sur plusieurs lignes si besoin. Désactivé : version courte, coupée à 40 caractères |
| `showLoaded` | booléen | `true` | Affiche pendant 15 s les skills, agents de plugin, connecteurs et outils chargés |
| `showTurn` | booléen | `true` | Affiche le chrono du tour en cours, puis les chiffres du dernier tour |
| `limitAlerts` | booléen | `true` | Notifie quand une limite passe 80 % et 90 %, et quand elle est remise à zéro |
| `sessionLabel` | texte | `S` | Libellé du bloc Session |
| `fiveHourLabel` | texte | `5h` | Libellé du bloc 5 heures |
| `weekLabel` | texte | `Week` | Libellé du bloc hebdomadaire |
| `refreshSeconds` | nombre | `30` | Intervalle de relecture de la consommation (5 s minimum) |

Exemple :

```json
{
  "pluginConfigs": {
    "better-hud@inline": {
      "options": { "showPace": false, "weekLabel": "Semaine" }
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
