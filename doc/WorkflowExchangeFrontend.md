# Zadání: export a import konfigurace workflow ve frontendové aplikaci

## Cíl

Frontend má umožnit administrátorovi:

1. exportovat konfiguraci vybraného workflow do JSON souboru spravovaného IotAPI;
2. importovat JSON souboru workflow na základě jeho stabilního `code`;
3. srozumitelně zobrazit výsledek, konflikty a chyby bez změny databázového ID workflow.

Export/import neslouží pro historii běhů, stav podmínek ani vytvořené tasky. Přenáší se pouze konfigurační část workflow.

## Backend kontrakt

### Export

```http
POST /IoTAPI/api/workflows/{id}/export
```

Request body: není.

Úspěšná odpověď `200`:

```json
{
  "success": true,
  "code": "CHLADNICKA.VYSOKY.PRIKON",
  "path": "C:\\IotAPI\\config\\Workflow\\CHLADNICKA.VYSOKY.PRIKON.json"
}
```

Backend zapíše soubor do:

```text
{Configuration:ExchangeDirectory}/Workflow/{code}.json
```

Frontend nesmí vytvářet cestu k souboru ani provádět lokální zápis na server. Pole `path` je informační a nemusí být plně viditelné ve veřejném rozhraní, pokud by odhalovalo interní adresářovou strukturu.

### Import

```http
POST /IoTAPI/api/workflows/import/{code}
```

`code` musí být URL-encoded.

Request body: není.

Úspěšná odpověď `200`:

```json
{
  "success": true,
  "workflow": {
	"id": 7,
	"code": "CHLADNICKA.VYSOKY.PRIKON",
	"name": "Chladnička – vysoký příkon",
	"description": "...",
	"enabled": false,
	"definitionjson": "...",
	"intervalseconds": 60,
	"timezone": "Europe/Prague",
	"created_at": "...",
	"updated_at": "..."
  }
}
```

Backend načte soubor:

```text
{Configuration:ExchangeDirectory}/Workflow/{code}.json
```

Párování se provádí výhradně podle `code`:

- existující workflow se stejným `code` se aktualizuje;
- chybějící workflow se vytvoří;
- databázové `id` se při importu nepoužívá a nesmí být součástí importovaného JSON.

## Formát exportovaného JSON

```json
{
  "code": "CHLADNICKA.VYSOKY.PRIKON",
  "name": "Chladnička – vysoký příkon",
  "description": "Vytvoří task při vysokém příkonu.",
  "enabled": false,
  "intervalSeconds": 60,
  "timezone": "Europe/Prague",
  "definition": {
	"operator": "all",
	"conditions": [
	  {
		"key": "high-power-5m",
		"type": "sample_duration",
		"deviceCode": "HA.sensor.smart_plug_lednicka_power_2",
		"operator": "greater_than",
		"value": 100,
		"durationSeconds": 300,
		"maxAgeSeconds": 180
	  }
	],
	"trigger": {
	  "mode": "on_transition",
	  "cooldownSeconds": 3600
	},
	"actions": [
	  {
		"type": "create_task",
		"targetDeviceCode": "HA.select.smart_plug_lednicka_indicator_light_mode_2",
		"command": "SET WARNING"
	  }
	]
  }
}
```

### Nepřenášené hodnoty

Frontend nesmí očekávat ani zobrazovat jako editovatelnou součást exportu:

- `id` workflow;
- databázové `deviceId`, `targetDeviceId` ani jiné reference zařízení přes ID;
- `created_at`, `updated_at`, `next_run_at`, `locked_until`;
- stavy podmínek;
- historii běhů;
- vytvořené tasky;
- související relace `states` a `runs`.

Reference zařízení musí být vždy přenášeny jako:

- `deviceCode` pro podmínky;
- `targetDeviceCode` pro akce.

## Povinná změna editace workflow

Při vytvoření i úpravě workflow musí frontend pracovat s polem `code`.

### UI pole

Label: `Kód workflow`.

Validace:

- pole je povinné pro nové workflow;
- maximálně 100 znaků;
- povoleny pouze ASCII písmena, číslice, `.`, `_`, `-`;
- unikátnost kontroluje backend;
- při editaci existujícího workflow frontend zobrazí code a odešle jej v payloadu;
- code lze změnit jen vědomě; tím se změní název exportního souboru a identita pro budoucí import.

Příklad payloadu create/update:

```json
{
  "code": "CHLADNICKA.VYSOKY.PRIKON",
  "name": "Chladnička – vysoký příkon",
  "description": "...",
  "enabled": false,
  "intervalSeconds": 60,
  "timezone": "Europe/Prague",
  "definition": {}
}
```

Backend kvůli zpětné kompatibilitě zachová původní code, pokud starší frontend při update code nepošle. Nový frontend však code musí posílat vždy.

## UX seznamu workflow

Pro každý řádek seznamu přidat akci `Exportovat konfiguraci`.

Akce:

1. Zakázat tlačítko během požadavku.
2. Zavolat export endpoint s ID workflow.
3. Po úspěchu zobrazit notifikaci:

```text
Workflow {code} byl exportován.
```

4. Zobrazit pouze název souboru `{code}.json`. Interní absolutní cesta se nemusí zobrazovat.
5. Nepřesměrovávat a neměnit seznam workflow.

## UX importu

Na stránce správy workflow přidat akci `Importovat konfiguraci`.

Doporučený flow:

1. Otevřít dialog.
2. Vyžadovat workflow `code`; nepřijímat databázové ID.
3. Zobrazit očekávaný název souboru `{code}.json` v podsložce konfigurací `Workflow`.
4. Po potvrzení zavolat import endpoint.
5. Během požadavku zakázat potvrzení.
6. Po úspěchu zodpovědět backendovou workflow a:
   - pokud stejné `id` je již v seznamu, nahradit záznam;
   - pokud jej v seznamu není, přidat jej;
   - převést odpověď přes stávající `parseWorkflow` normalizaci;
   - znovu načíst seznam, pokud odpověď nelze spolehlivě promítnout do stávajícího stavu.
7. Zobrazit notifikaci:

```text
Workflow {code} byl importován.
```

Nepředpokládat, že import vždy vytvoří novou workflow. Musí fungovat jako update-or-create podle `code`.

## Klientská validace importu

Před requestem:

- odstranit pouze okrajové bílé znaky;
- požadovat neprázdný code;
- použít stejný regex jako editor: `^[A-Za-z0-9_.-]+$`;
- maximálně 100 znaků;
- použít `encodeURIComponent(code)` při sestavení URL;
- frontend nesmí převádět code na databázové ID.

JSON soubor se klientsky neuploaduje. Backend jej načítá z konfigurovaného serverového adresáře. Pokud je požadován upload přímo z prohlížeče, jedná se o samostatnou změnu backend kontraktu a není součástí tohoto zadání.

## Zpracování chyb

### Export

| Stav | Reakce FE |
|---|---|
| `404` | Workflow již neexistuje; odstranit jej ze seznamu nebo seznam znovu načíst. |
| `400` | Zobrazit serverovou chybu; typicky neplatný code. |
| `500` | Zobrazit `Export workflow se nepodařil.` a serverový detail pouze jako rozbalitelnou diagnostiku. |
| síťová chyba | Zobrazit `Server pro export workflow není dostupný.` a umožnit opakování. |

### Import

| Stav | Reakce FE |
|---|---|
| `404` | `Soubor {code}.json nebyl nalezen ve workflow konfiguračním adresáři.` |
| `400` | Zobrazit validační chybu backendu, například neshodu code souboru nebo ID reference zařízení. |
| `409`, pokud bude doplněno | Zobrazit konflikt workflow code. |
| `500` | Zobrazit `Import workflow se nepodařil.` a diagnostický detail. |
| síťová chyba | Zobrazit `Server pro import workflow není dostupný.` a zachovat zadaný code v dialogu. |

Po chybě nesmí FE měnit seznam workflow ani předpokládat, že část operace byla úspěšná.

## Akceptační kritéria

1. Editor workflow obsahuje pole `code` a odesílá jej v create/update payloadu.
2. Export vybrané workflow volá `/api/workflows/{id}/export` a zobrazuje `{code}.json`.
3. Import vyžaduje code, volá `/api/workflows/import/{encodedCode}` a pracuje update-or-create.
4. Importovaná workflow se v seznamu zobrazuje po normalizaci standardní funkce `parseWorkflow`.
5. Reference zařízení nejsou zobrazovány ani odesílány jako databázová ID; používá se `deviceCode` a `targetDeviceCode`.
6. Chybové stavy jsou zobrazované s možností opakování a nemění lokální seznam.
7. Tlačítka exportu/importu jsou deaktivována během požadavku a chráněna proti dvojitému kliknutí.
8. FE neověřuje přístup k serverovému souborovému systému a neuploaduje lokální soubor.
