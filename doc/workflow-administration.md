# Administrace workflow – použití a implementace

## Dostupné obrazovky

- seznam: `#/administration/workflows`
- vytvoření: `#/administration/workflows/new`
- editace: `#/administration/workflows/{id}/edit`

Odkaz **Workflow** je v nabídce **Administration**. Po úspěšné publikační instalaci musí být dostupné URL `https://<host>/IoTAPI/api/workflows` podle `ApiAddress` z konfigurace.

## Struktura implementace

```text
wwwroot/app.js
  - routy workflow administrace
  - resolve čekající na načtení ApiAddress

wwwroot/views/workflowadmin.js
  - workflowApi: REST model a parser definitionjson
  - workflowDevicePicker: vyhledávač zařízení
  - workflowListController: seznam, filtry, enable/disable/delete
  - workflowEditController: editor, validace, payload a JSON náhled

wwwroot/views/workflowlist.html
  - seznam workflow

wwwroot/views/workflowedit.html
  - společný formulář pro vytvoření i editaci

wwwroot/workflow-admin.css
  - layout, podmínkové a akční karty, picker
```

## Datový tok

1. Route počká na dokončení `/api/Configuration/ConfigurationData`.
2. `workflowApi` sestaví URL z `$rootScope.ApiAddress + api/workflows`.
3. Seznam/detail přijde z `GET /api/workflows` nebo `GET /api/workflows/{id}`.
4. `definitionjson` se bezpečně parsuje; formulář pracuje se strukturovanou definicí.
5. Device picker načte zařízení z `GET /api/iot_device` a validuje, že kód existuje.
6. Při submitu se vytvoří standardní JSON payload:

```json
{
  "name": "...",
  "description": "...",
  "enabled": false,
  "intervalSeconds": 300,
  "timezone": "Europe/Prague",
  "definition": {
	"operator": "all",
	"conditions": [],
	"trigger": {},
	"actions": []
  }
}
```

7. Vytvoření používá `POST`, editace `PUT`.
8. Enable, disable a delete se provedou přes odpovídající endpointy a seznam se upraví lokálně bez restartu stránky.

## Podporované podmínky

- `sample_value`
- `sample_duration`
- `sample_changed`
- `sample_aggregate`
- `time_window`

Editor zobrazuje pouze relevantní pole, podporuje pořadí položek, unikátní key, `all/any`, převod sekund/minut/hodin a okno přes půlnoc.

## Akce

Podporována je akce `create_task`. Editor umožňuje více akcí, změnu pořadí, výběr cílového `DeviceCode` a zadání příkazu.

## Validace a chybové stavy

Klient ověřuje například:

- název,
- interval alespoň 5 sekund,
- alespoň jednu podmínku a akci,
- unikátní key,
- existující zařízení,
- číselná pole a nezáporné doby,
- `min <= max`,
- povinné `min`/`max` pro `between` a `outside`,
- `value` pro ostatní číselné operátory,
- časové hodnoty,
- alespoň jeden den u `time_window`.

UI rozlišuje načítání, ukládání, prázdný seznam, serverovou validaci 400, oprávnění 401/403, 404 a síťovou/serverovou chybu. Neplatný uložený `definitionjson` se automaticky nepřepisuje; uživatel musí explicitně potvrdit reset do nové definice.

## Testovací scénáře

Repozitář v současnosti neobsahuje frontend test runner. Ověření implementace je proto třeba provést scénářově:

1. Vytvořit workflow s jednou podmínkou a jednou akcí.
2. Přidat všech pět typů podmínek.
3. Změnit pořadí podmínek a akcí.
4. Odeslat stejný `key` ve dvou podmínkách a ověřit chybu.
5. Odstranit všechny podmínky a ověřit chybu.
6. Odstranit všechny akce a ověřit chybu.
7. Nastavit interval 4 sekundy a ověřit chybu.
8. U `between` nevyplnit `min` nebo `max`.
9. Nastavit záporný cooldown.
10. Zapnout/vypnout workflow v seznamu bez reloadu stránky.
11. Smazat workflow a potvrdit lokální odstranění řádku.
12. Použít neexistující DeviceCode ze starší konfigurace a změnit ho pickerem.
13. Vrátit z testovacího API HTTP 400 s `{ "error": "..." }` a ověřit text u formuláře.
14. Ověřit 401/403 uživatele bez role `SystemAdministrator`.
15. Ověřit starší neplatný `definitionjson`; formulář musí vyžadovat potvrzený reset.
16. Otevřít uloženou konfiguraci a ověřit zachování známých i neznámých JSON polí.
17. Ověřit varování při opuštění rozpracované editace.
18. Ověřit hard refresh na route new/edit; controller nesmí předběhnout načtení `ApiAddress`.

## Stav ověření

- Projekt je možné úspěšně sestavit přes Visual Studio Build / `run_build`.
- Živý endpoint `/IoTAPI/api/workflows` musí být nasazen spolu s backend API. Pokud ještě není dostupný, UI korektně zobrazí chybu načtení/404.
- Před produkčním použitím je nutné otestovat reálnou cookie autentizaci a roli `SystemAdministrator`.
