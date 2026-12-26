# Zadání: Administrace workflow – uživatelské rozhraní

## Cíl

Vytvořit administrační GUI pro správu konfigurací workflow v IotAPI se zachovanim architektonickych principů popsaných v architecture.md.

GUI se napojí na existující REST API `/api/workflows`.

Tato fáze zahrnuje:

- seznam workflow,
- vytvoření a editaci workflow,
- zapnutí a vypnutí workflow,
- smazání workflow,
- strukturovanou editaci definice workflow,
- validaci formuláře.

Tato fáze neřeší:

- ruční spouštění workflow,
- monitorování běhů,
- historii `workflow_run`,
- runtime stav `workflow_state`,
- správu tasků vytvořených workflow.

## Backend API

Základní URL:

```text
/api/workflows
```

| Metoda | Endpoint | Význam | Oprávnění |
|---|---|---|---|
| GET | `/api/workflows` | Seznam workflow | veřejný |
| GET | `/api/workflows/{id}` | Detail workflow | veřejný |
| POST | `/api/workflows` | Vytvoření workflow | `SystemAdministrator` |
| PUT | `/api/workflows/{id}` | Úprava workflow | `SystemAdministrator` |
| PUT | `/api/workflows/{id}/enable` | Zapnutí workflow | `SystemAdministrator` |
| PUT | `/api/workflows/{id}/disable` | Vypnutí workflow | `SystemAdministrator` |
| DELETE | `/api/workflows/{id}` | Smazání workflow | `SystemAdministrator` |

Administrativní operace používají stávající cookie autentizaci aplikace. Fetch požadavky musí odesílat cookies.

## Model workflow

Backend vrací seznam/detail například takto:

```json
{
  "id": 12,
  "name": "Chladnička – vysoký příkon",
  "description": "Vytvoří task při dlouhodobě vysokém příkonu.",
  "enabled": false,
  "definitionjson": "{...JSON string...}",
  "intervalseconds": 60,
  "timezone": "Europe/Prague",
  "next_run_at": "2026-12-25T22:00:00Z",
  "locked_until": null,
  "created_at": "2026-12-25T20:00:00Z",
  "updated_at": "2026-12-25T20:00:00Z"
}
```

Tělo pro vytvoření/úpravu:

```json
{
  "name": "Chladnička – vysoký příkon",
  "description": "Vytvoří task při dlouhodobě vysokém příkonu.",
  "enabled": false,
  "intervalSeconds": 60,
  "timezone": "Europe/Prague",
  "definition": {
	"operator": "all",
	"conditions": [],
	"trigger": {},
	"actions": []
  }
}
```

Při načtení detailu se `definitionjson` zpracuje JSON parserem. GUI musí být strukturované; nepřepisovat raw databázový model ručně.

## Obrazovky

### Seznam workflow

URL:

```text
/administration/workflows
```

Zobrazit tabulku s:

- názvem,
- stavem `Zapnuto / Vypnuto`,
- intervalem,
- časovou zónou,
- počtem podmínek,
- počtem akcí,
- datem poslední změny,
- akcemi `Upravit`, `Zapnout/Vypnout`, `Smazat`.

Požadavky:

- filtrování podle názvu,
- filtr `Všechna / Zapnutá / Vypnutá`,
- prázdný stav, pokud workflow neexistují,
- tlačítko `Nové workflow`,
- potvrzení před smazáním,
- lokální aktualizace seznamu po změně bez reloadu stránky.

### Vytvoření/editace

Použít jednu společnou komponentu:

```text
/administration/workflows/new
/administration/workflows/{id}/edit
```

Formulář má čtyři sekce:

1. Základní nastavení.
2. Podmínky.
3. Spouštěcí pravidlo.
4. Akce.

## Základní nastavení

| Pole | Povinné | Typ | Pravidla |
|---|---:|---|---|
| Název | ano | text | max. 200 znaků |
| Popis | ne | textarea | volitelný |
| Zapnuto | ano | switch/checkbox | výchozí `false` |
| Interval | ano | číslo | minimum 5 sekund |
| Časová zóna | ano | text/select | výchozí `Europe/Prague` |

Uživatel může zadat interval v sekundách/minutách/hodinách, ale API dostane výsledný počet sekund.

V režimu editace zobrazit readonly:

- `next_run_at`,
- `locked_until`,
- `created_at`,
- `updated_at`.

## Podmínky

Definice:

```json
{
  "operator": "all",
  "conditions": []
}
```

Složení podmínek:

- `all` – všechny podmínky musí být splněny,
- `any` – stačí jedna splněná podmínka.

Musí být možné:

- přidat/odebrat podmínku,
- změnit pořadí,
- změnit typ,
- zobrazit srozumitelný český popis.

Každá podmínka musí mít unikátní `key`, například `condition-1`.

### `sample_value`

```json
{
  "key": "condition-1",
  "type": "sample_value",
  "deviceCode": "HA.sensor.smart_plug_lednicka_power_2",
  "operator": "greater_than",
  "value": 100,
  "maxAgeSeconds": 180
}
```

Formulář obsahuje DeviceCode, operátor, hodnotu a maximální stáří vzorku.

Operátory:

- `equals` – rovná se,
- `not_equals` – nerovná se,
- `less_than` – menší než,
- `less_than_or_equal` – menší nebo rovno,
- `greater_than` – větší než,
- `greater_than_or_equal` – větší nebo rovno,
- `between` – v rozmezí,
- `outside` – mimo rozmezí.

Pro `between` a `outside` zobrazit pole `min` a `max`.

### `sample_duration`

```json
{
  "key": "condition-2",
  "type": "sample_duration",
  "deviceCode": "HA.sensor.smart_plug_lednicka_power_2",
  "operator": "greater_than",
  "value": 100,
  "durationSeconds": 300,
  "maxAgeSeconds": 180
}
```

Formulář obsahuje stejné porovnání hodnoty jako `sample_value`, dobu platnosti a maximální stáří vzorku. Doba může být zadána v sekundách/minutách, ale API dostane `durationSeconds`.

### `sample_changed`

```json
{
  "key": "condition-3",
  "type": "sample_changed",
  "deviceCode": "HA.sensor.smart_plug_lednicka_power_2",
  "direction": "rising",
  "minimumDelta": 50,
  "maxAgeSeconds": 120
}
```

Směr změny:

- `any` – libovolná,
- `rising` – zvýšení,
- `falling` – snížení.

### `sample_aggregate`

```json
{
  "key": "condition-4",
  "type": "sample_aggregate",
  "deviceCode": "HA.sensor.smart_plug_lednicka_power_2",
  "windowSeconds": 900,
  "aggregate": "average",
  "operator": "greater_than",
  "value": 80
}
```

Agregace:

- `average` – průměr,
- `min` – minimum,
- `max` – maximum,
- `sum` – součet.

### `time_window`

```json
{
  "key": "condition-5",
  "type": "time_window",
  "timezone": "Europe/Prague",
  "days": ["Monday", "Tuesday"],
  "from": "18:00",
  "to": "23:30"
}
```

Formulář obsahuje časovou zónu, dny, čas od/do. Musí podporovat okno přes půlnoc, například `22:00–06:00`. Pokud není vyplněna lokální zóna, použije se zóna workflow.

## Spouštěcí pravidlo

```json
{
  "trigger": {
	"mode": "on_transition",
	"cooldownSeconds": 3600
  }
}
```

Režimy:

- `on_transition` – akce při přechodu z nesplněno/neznámo na splněno,
- `while_true` – opakování akce během splnění po vypršení cooldownu.

Formulář nabídne výběr režimu a cooldown se srozumitelným vysvětlením. Výchozí režim je `on_transition`, výchozí cooldown `3600` sekund.

## Akce

Aktuálně jediná podporovaná akce:

```json
{
  "type": "create_task",
  "targetDeviceCode": "HA.select.smart_plug_lednicka_indicator_light_mode_2",
  "command": "SET WARNING"
}
```

Formulář akce obsahuje:

- typ – zatím readonly `create_task`,
- cílové DeviceCode,
- command/task příkaz.

Je nutné podporovat více položek v poli akcí.

## DeviceCode picker

Data číst z:

```http
GET /api/iot_device
```

Požadavky:

- vyhledávání podle názvu a `code`,
- vybírat pouze existující zařízení,
- zobrazit název i `code`,
- uložit pouze `device.code`,
- automaticky zařízení nezakládat.

U starší konfigurace s neexistujícím DeviceCode zobrazit varování, zachovat původní hodnotu a umožnit ji změnit.

## Validace

Klientská validace:

- název nesmí být prázdný,
- interval musí být alespoň 5,
- alespoň jedna podmínka a akce,
- unikátní `key`,
- vybrané DeviceCode,
- platná číselná pole,
- `min <= max`,
- interval/doba/cooldown nejsou záporné,
- pro `between/outside` jsou zadána `min` i `max`,
- pro ostatní číselné operátory je zadáno `value`.

Backend může vrátit HTTP 400 například:

```json
{
  "error": "Definition must contain at least one condition."
}
```

Serverovou chybu zobrazit u formuláře.

## UX požadavky

- Administrativní desktop/tablet rozhraní.
- Formulář musí být srozumitelný bez ruční znalosti JSON.
- Dynamicky zobrazovat pouze pole relevantní pro typ.
- Vysvětlení pod polem každého konkrétního nastavení.
- Vizuálně odlišit podmínky a akce.
- Varovat před opuštěním rozpracovaného formuláře.
- Zablokovat submit během ukládání.
- Zobrazit toast/notifikaci po úspěchu.
- Nabídnout JSON náhled odesílané definice.
- Neposílat `undefined`.
- Použít standardní JSON serializer.

Po úspěšném vytvoření přejít dle konvence aplikace na seznam nebo editaci.

## Chybové stavy

Rozlišit:

- načítání,
- ukládání,
- prázdný seznam,
- chybu načtení,
- HTTP 400 – validace,
- HTTP 401/403 – oprávnění,
- HTTP 404 – workflow nenalezeno,
- chybu sítě,
- neočekávanou chybu serveru.

Mazání musí mít explicitní potvrzení.

## Testovací scénáře

1. Vytvoření workflow s jednou podmínkou a akcí.
2. Vytvoření se všemi pěti typy podmínek.
3. Editace bez ztráty JSON polí.
4. Duplicitní `key`.
5. Bez podmínky.
6. Bez akce.
7. Interval menší než 5.
8. `between` bez `min` nebo `max`.
9. Záporný cooldown.
10. Zapnutí/vypnutí workflow.
11. Smazání workflow.
12. Neexistující DeviceCode.
13. Serverová odpověď HTTP 400.
14. Nedostatečná role uživatele.
15. Starší/neplatný `definitionjson`.

## Výstup agenta

Dodat:

1. Implementované administrační GUI.
2. API modely/typy.
3. Komponentu seznamu workflow.
4. Komponentu formuláře workflow.
5. Dynamický editor podmínek a akcí.
6. DeviceCode picker.
7. JSON náhled definice.
8. Ošetření chyb a loading stavů.
9. Testy podle frameworku projektu.
10. Dokumentaci spuštění a použití.

## Akceptační kritéria

Administrátor bez ruční editace JSON musí moci:

- vytvořit kompletní workflow,
- přidat/upravit podmínky,
- přidat `create_task` akci,
- zapnout/vypnout workflow,
- smazat workflow,
- znovu otevřít uloženou konfiguraci,
- zobrazit payload a pochopit validační chyby.

GUI zatím nebude obsahovat tlačítka pro ruční spuštění workflow ani obrazovky historie běhů/runtime stavu.
