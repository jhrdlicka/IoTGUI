# Administrace workflow – použití a implementace

## Dostupné obrazovky

- seznam: `#/administration/workflows`
- vytvoření: `#/administration/workflows/new`
- editace: `#/administration/workflows/{id}/edit`
- monitoring běhů: `#/administration/workflows/monitoring`
- monitoring konkrétní workflow: `#/administration/workflows/{id}/monitoring`

Odkaz **Workflow** je v nabídce **Administration**. Po úspěšné publikační instalaci musí být dostupné URL `https://<host>/IoTAPI/api/workflows` podle `ApiAddress` z konfigurace.

## Struktura implementace

```text
wwwroot/app.js
  - routy workflow administrace
  - resolve čekající na načtení ApiAddress

wwwroot/views/workflowadmin.js
  - workflowApi: REST model, parser definitionjson, dry-run evaluate endpoint, clone endpoint
  - workflowDevicePicker: vyhledávač zařízení
  - workflowListController: seznam, filtry, bezpečná aktivace/deaktivace/delete + re-fetch detailu + dialog klonování instance
  - workflowEditController: editor, lokální validace, field-level chyby, ověření, aktivace/deaktivace, payload a JSON náhled

wwwroot/views/workflowlist.html
  - seznam workflow

wwwroot/views/workflowedit.html
  - společný formulář pro vytvoření i editaci

wwwroot/views/workflowmonitoring.html
  - monitoring historie runů, filtrů, detailu runu a aktuálního state

wwwroot/workflow-admin.css
  - layout, podmínkové a akční karty, picker, modal detailu runu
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

7. Vytvoření používá `POST`, editace `PUT`; po mutaci se dotáhne autoritativní detail `GET /api/workflows/{id}`.
8. Ověření používá `POST /api/workflows/{id}/evaluate` s `dryRun: true`.
9. Aktivace/deaktivace používá `PUT /api/workflows/{id}/enable|disable`; po úspěchu (`204`) se znovu načte detail.
10. Klonování instance používá `POST /api/workflows/{id}/clone` a odesílá nový název (`{původní název} (Klon)`), stav `enabled` převzatý ze zdroje a kompatibilně i výchozí `conditionKey`/`actionIndex` ze zdroje; ostatní parametry i zařízení se kopírují ze vzoru. Po `201` se načte autoritativní detail nové workflow.
11. Export workflow používá `POST /api/workflows/{id}/export` a backend uloží `{code}.json` do ExchangeDirectory/Workflow; FE pouze zobrazí výsledek a neleze na souborový systém. Import používá dialogový `POST /api/workflows/import/{encodedCode}`, update-or-create podle stabilního `code`.
12. Monitoring načítá paralelně historii runů (`GET /api/workflows/{id}/runs?take=`) a aktuální state (`GET /api/workflows/{id}/state`) se zachováním posledních dat při dílčím selhání. Možnost `take` je rozšířena až na 5000 záznamů. Obnovování průběžných runů a state probíhá přes SignalR události `iot_workflow_run` a `iot_workflow_state`; 15sekundový polling není použit.
13. Detail runu umí načíst detail vytvořeného tasku přes stávající endpoint `GET /api/iot_task/{id}`.

## Podporované podmínky

- `sample_value`
- `sample_duration`
- `sample_changed`
- `sample_aggregate`
- `time_window`

Editor zobrazuje pouze relevantní pole, podporuje pořadí položek, unikátní key, `all/any`, převod sekund/minut/hodin a okno přes půlnoc.

## Akce

Podporována je akce `create_task`. Editor umožňuje více akcí, změnu pořadí, výběr cílového `DeviceCode` a zadání příkazu.

## Validace, ověření a aktivace

Editor má dvouvrstvou ochranu:

1. **Lokální validace** (blokuje odeslání):
   - povinný název po trim,
   - `intervalSeconds` celé číslo >= 5,
   - povinná časová zóna,
   - `definition.operator` jen `all|any`,
   - `trigger.mode` jen `on_transition|while_true`,
   - `cooldownSeconds` celé číslo >= 0,
   - alespoň 1 podmínka a 1 akce,
   - unikátní `key` podmínek bez rozlišení velikosti písmen,
   - validace povinných polí dle typu podmínky,
   - podpora operátorů `equals/not_equals/less.../greater.../between/outside`,
   - podpora agregací `average`, `min|minimum`, `max|maximum`, `sum`,
   - `create_task` s povinným `targetDeviceCode` a `command`.

2. **Serverové ověření (dry-run)**:
   - tlačítko **Ověřit workflow**,
   - u konceptu nebo neuložených změn se nejprve uloží aktuální verze,
   - vyhodnocení vrací stav celé workflow i každé podmínky (`true|false|null`),
   - `null` je zobrazeno jako **NEZNÁMÉ** (nikoli technická chyba),
   - výsledek je svázán s fingerprintem uložené verze (`updated_at`/snapshot) a při další změně se označí jako neaktuální.

Aktivaci lze provést až když je workflow uložená, bez neuložených změn a aktuální uložená verze má úspěšný dry-run. Aktivace/deaktivace běží odděleně přes endpointy `enable/disable`.

Monitoring běhů rozlišuje stavy `RUNNING/EVALUATED/NO_ACTION/ACTION_CREATED/FAILED`, výsledky `SPLNĚNO/NESPLNĚNO/NEZNÁMÉ`, nekonzistenci `ACTION_CREATED` bez `created_task_id`, chybný/neparsovatelný snapshot a dostupnost navázaného tasku. Auto-refresh lze zapnout/vypnout; po `401/403` se automatické obnovování zastaví.

Na seznamu workflow je dostupné **Vytvořit instanci**: dialog umožní parametricky naklonovat workflow pro jiné zařízení (device/target/duration/command/interval/timezone), validuje vstupy na klientovi a po úspěchu otevře editor nové instance s upozorněním na nutnost dry-run ověření před aktivací.

UI rozlišuje načítání, ukládání, ověřování, aktivaci, deaktivaci, prázdný seznam, serverovou validaci 400, oprávnění 401/403, 404 a síťovou/serverovou chybu. Neplatný uložený `definitionjson` se automaticky nepřepisuje; uživatel musí explicitně potvrdit reset do nové definice.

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
