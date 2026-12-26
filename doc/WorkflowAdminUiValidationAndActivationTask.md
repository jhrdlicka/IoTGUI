# Zadání: validace a aktivace workflow v administraci

## Cíl

Rozšiř existující administraci workflow o:

1. validaci konfigurace před uložením,
2. zkušební vyhodnocení workflow proti aktuálním datům,
3. bezpečné zapnutí a vypnutí workflow,
4. jasné zobrazení validačních chyb a výsledku každé podmínky.

V této fázi neřeš spuštění workflow, monitoring běhů ani historii běhů. Tyto části rozšiřovat nemusíš.

## Kontext

Backend už obsahuje správu workflow pod `/api/workflows`. Každé workflow má základní údaje:

```ts
type Workflow = {
  id: number;
  name: string;
  description?: string | null;
  enabled: boolean;
  intervalSeconds: number;
  timezone: string;
  definitionJson: string;
  next_run_at?: string | null;
  created_at?: string;
  updated_at?: string;
};
```

Názvy serializovaných vlastností v odpovědi musíš potvrdit v aktuálním API; UI nesmí předpokládat camelCase, pokud backend vrací přesně názvy entity.

Definice workflow je objekt, který backend ukládá jako JSON:

```json
{
  "operator": "all",
  "conditions": [
	{
	  "key": "power-5m",
	  "type": "sample_duration",
	  "deviceCode": "HA.sensor.power",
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
	  "targetDeviceCode": "HA.select.warning-mode",
	  "command": "SET WARNING"
	}
  ]
}
```

## Existující API

### Uložení

- `POST /api/workflows` – vytvoření
- `PUT /api/workflows/{id}` – úprava

Request:

```ts
type WorkflowUpsertRequest = {
  name: string;
  description?: string;
  enabled: boolean;
  intervalSeconds: number;
  timezone: string;
  definition: object;
};
```

Význam `enabled` při vytvoření/úpravě:

- nová workflow doporučeně ukládej jako `enabled: false`,
- zapnutí prováděj samostatným endpointem až po úspěšné validaci,
- backend může vrátit `400` s tělem `{ "error": "..." }`.

### Zkušební vyhodnocení a validace

```http
POST /api/workflows/{id}/evaluate
Content-Type: application/json

{
  "dryRun": true
}
```

Očekávaný typ odpovědi:

```ts
type WorkflowEvaluation = {
  result: boolean | null;
  conditions: Array<{
	key: string;
	type: string;
	result: boolean | null;
	reason: string;
	value?: number | null;
	previousValue?: number | null;
	sampleId?: number | null;
	sampleTimestampUtc?: string | null;
	state?: Record<string, unknown> | null;
  }>;
  evaluatedAtUtc: string;
  wouldCreateAction: boolean;
};
```

Semantika výsledku:

- `true` = podmínka je splněna,
- `false` = podmínka není splněna,
- `null` = stav je neznámý, například chybějící, neplatný nebo příliš starý vzorek.

`dryRun: true` nevytváří task ani historii běhu. Slouží pouze pro zkušební vyhodnocení již uložené workflow.

Samostatný endpoint `/validate` není k dispozici. Nepřidávej závislost na neexistujícím endpointu bez koordinace s backend agentem.

### Aktivace

```http
PUT /api/workflows/{id}/enable
PUT /api/workflows/{id}/disable
```

Oba endpointy vracejí:

- `204 No Content` při úspěchu,
- `404 Not Found`, pokud workflow neexistuje,
- autentizační/autorizační chybu, pokud uživatel nemá roli `SystemAdministrator`.

Po aktivaci/deaktivaci načti detail workflow znovu; nepředpokládej změnu na klientovi jako jedinou pravdu.

## Požadované uživatelské chování

### 1. Lokální validace editoru

Na formuláři zaváděj validaci, která neumožní odeslání neplatné konfigurace. Validuj minimálně:

- `name` je povinný a po trim není prázdný,
- `intervalSeconds` je celé číslo a minimálně `5`,
- `timezone` je povinná nebo může být zobrazena jako výchozí `UTC`,
- `definition.operator` je `all` nebo `any`,
- existuje alespoň jedna podmínka,
- existuje alespoň jedna akce,
- každý klíč podmínky je povinný, neprázdný a unikátní (bez rozlišení velikosti písmen),
- `trigger.mode` je `on_transition` nebo `while_true`,
- `cooldownSeconds` je celé číslo minimálně `0`,
- typ podmínky je jeden z podporovaných typů,
- typ akce je `create_task`.

Podporované typy podmínek a jejich povinná pole:

| Typ | Povinná pole |
|---|---|
| `sample_value` | `key`, `deviceCode`, `operator`, `value` nebo rozsah `min/max` podle operátoru |
| `sample_duration` | `key`, `deviceCode`, `operator`, `value`, `durationSeconds >= 1` nebo rozsah `min/max` podle operátoru |
| `sample_changed` | `key`, `deviceCode`, `direction` (`any`, `rising`, `falling`), `minimumDelta` |
| `sample_aggregate` | `key`, `deviceCode`, `windowSeconds >= 1`, `aggregate`, `operator`, příslušná hodnota/rozsah |
| `time_window` | `key`, `days`, `from`, `to`; `timezone` podmínky je volitelná |

Podporované porovnávací operátory:

- `equals`
- `not_equals`
- `less_than`
- `less_than_or_equal`
- `greater_than`
- `greater_than_or_equal`
- `between`
- `outside`

Podporované agregace:

- `average`
- `minimum` nebo `min`
- `maximum` nebo `max`
- `sum`

Akce `create_task` vyžaduje neprázdné `targetDeviceCode` a `command`.

`maxAgeSeconds`, pokud je zadáno, musí být celé číslo minimálně `0`.

Chyby zobraz přímo u příslušného pole. Přidej souhrn chyb do horní části formuláře. Označené pole při opravě znovu validuj.

### 2. Validace přes backend

Přidej tlačítko **Ověřit workflow**.

Pracovní postup:

1. Proveď lokální validaci.
2. Pokud jde o neuloženou workflow, nejprve ji vytvoř jako `enabled: false` a ID načti z odpovědi.
3. Pokud je workflow uložená, nejprve ulož změny s `enabled: false` (nebo zachovej aktuální vypnutý stav).
4. Zavolej `POST /api/workflows/{id}/evaluate` s `dryRun: true`.
5. Zobraz výsledek všech podmínek.

Je-li workflow již aktivní a ověřuješ pouze její definici, neměň automaticky její aktivní stav pouze kvůli validaci. Upravenou neuloženou definici ale nelze serverově evaluovat bez převádění editoru do uloženého stavu; uživatele na to jasně upozorni před uložením.

Backendová validace může za běhu vrátit `400` nebo `404`. Zobraz chybu backendu jako srozumitelný český text bez ztráty původního detailu API.

### 3. Zobrazení výsledku ověření

Po dry-run zobraz panel **Výsledek ověření** obsahující:

- čas vyhodnocení,
- celkový stav `SPLNĚNO`, `NESPLNĚNO` nebo `NEZNÁMÉ`,
- informaci, zda by akce vznikla (`wouldCreateAction`),
- jednu řádku pro každou podmínku s klíčem, typem, výsledkem a důvodem,
- nalezenou hodnotu, předchozí hodnotu a čas vzorku, pokud jsou dostupné.

`result: null` není chyba validace. Je to neznámý datový stav a musí být vizuálně odlišen od `true` i `false`.

Serverová syntaktická/strukturální chyba validace, chyba chybějícího zařízení nebo chyba vyhodnocení musí mít stav **Ověření selhalo** a umožnit opětovné spuštění.

### 4. Aktivace workflow

Přidej ovládání **Aktivovat workflow** / **Deaktivovat workflow**.

Tlačítko aktivace musí být povolené až poté, co:

- je workflow uložená,
- nemá neuložené změny,
- byla stejná uložená verze úspěšně ověřena přes dry-run.

Ověření považuj za úspěšně dokončené i tehdy, pokud některá podmínka nebo celkový `result` je `null` (`UNKNOWN`). `UNKNOWN` znamená nedostupný datový stav, nikoli neplatnou strukturu workflow. Aktivaci proto v takovém případě blokuj pouze tehdy, pokud API dry-run vrátí technickou nebo validační chybu.

Výsledek ověření musí být spojený s konkrétní uloženou verzí workflow. Přidej u výsledku neviditelný i uživateli srozumitelný fingerprint/čas `updated_at`; po novém uložení se předchozí ověření stává neplatným a aktivaci znovu zablokuj, dokud není aktuální definice ověřena.

Bezpečný postup aktivace:

1. Ujisti se, že formulář nemá neuložené změny. Pokud ano, vyžaduj jejich uložení a následné ověření před aktivací.
2. Ověř, že aktuální uložená verze má úspěšný dry-run.
3. Vypni ovládací prvek během requestu.
4. Zavolej `PUT /api/workflows/{id}/enable`.
5. Po úspěchu znovu načti detail workflow.
6. Zobraz toast/banner „Workflow byla aktivována“ a aktualizuj stav.
7. Při `404`, `401`, `403` nebo jiné chybě zachovej původní stav v UI a zobraz chybu.

Doporučené potvrzovací okno při aktivaci:

> Aktivovat workflow „Název“? Aktivní workflow bude vyhodnocována každých {intervalSeconds} sekund a při splnění může vytvořit úkol.

Při deaktivaci použij samostatné potvrzení a zavolej `/disable`. Deaktivace nesmí mazat workflow, její definici, stav ani historii.

Rozlišuj minimálně tyto UI stavy:

- `Koncept` – workflow není dosud uložena,
- `Vypnuto` – workflow je uložená a `enabled = false`,
- `Aktivní` – workflow je uložená a `enabled = true`,
- `Ověřuje se`,
- `Aktivuje se`,
- `Deaktivuje se`.

### 5. Napojení na editor

Na listu workflow zobraz:

- název,
- stav Aktivní/Vypnuto,
- interval,
- časové pásmo,
- poslední aktualizaci,
- akce detail/úprava/aktivace.

V detailu a editoru zobraz:

- stav workflow,
- tlačítko Ověřit,
- výsledek posledního ověření,
- tlačítko Aktivovat nebo Deaktivovat podle aktuálního stavu,
- upozornění na neuložené změny.

Po změně definice invalidate (skryj nebo označ jako neaktuální) výsledek posledního ověření. Nesmí se vizuálně vydávat za ověření aktuální neuložené definice.

## Technické požadavky

- Použij stávající HTTP klient, autentizaci, toast/notifikace a designový systém projektu.
- Přidej typy odpovědí; nepoužívej `any` bez nutnosti.
- Udržuj validaci v testovatelných čistých funkcích/schema, ne přímo rozházenou v JSX komponentách.
- Neprováděj paralelně více mutací stejného workflow; používej loading/disabled stav.
- Neztrácej data formuláře při chybě serveru.
- Po každé mutaci dotáhni autoritativní detail z API.
- Neimplementuj vlastní backend validaci nebo výběr podmínek podle výsledků DB na klientovi. Klient má pouze včas zachytit zjevné chyby formuláře.
- Neautorizované volání zobraz jako akci vyžadující přihlášení/oprávnění, ne jako technickou chybu serveru.

## Testovací scénáře

1. Uložení prázdného názvu se na klientovi zastaví a zobrazí chyba.
2. Interval menší než 5 se nepovolí odeslat.
3. Dvě podmínky se stejným key jsou odmítnuty.
4. `between` bez `min` nebo `max` je odmítnuto.
5. `sample_duration` bez `durationSeconds` je odmítnuto.
6. Neplatný typ podmínky nebo akce je odmítnut a vysvětlen.
7. Ověření neuložené workflow proběhne až po jejím bezpečném vytvoření jako vypnuté.
8. Ověření vrátí směs `true`, `false` a `null`; UI správně rozliší všechny tři stavy.
9. Backend vrátí `400 { "error": "..." }`; formulář zachová data a zobrazí detail chyby.
10. Aktivace vrátí `204`; UI znovu načte detail a zobrazí `Aktivní`.
11. Aktivace vrátí `403`; workflow zůstane zobrazená podle původního serverového stavu.
12. Deaktivace vrátí úspěch; definice a historie zůstanou zachovány.
13. Změna editoru po ověření označí předchozí výsledek jako neaktuální.
14. Dvojklik na aktivaci nevyvolá duplicitní request.

## Akceptační kritéria

- Uživatel může vytvořit nebo upravit workflow a před uložením dostane lokální validační zpětnou vazbu.
- Uživatel může workflow ověřit přes dry-run a vidí výsledky jednotlivých podmínek.
- `UNKNOWN` (`null`) je jasně odlišeno od `false` i technické chyby a samo o sobě neblokuje aktivaci.
- Workflow se standardně vytváří vypnutá.
- Workflow lze aktivovat až po úspěšném dry-runu přesně aktuální uložené verze a deaktivovat samostatným endpointem.
- Stav UI se po každé mutaci aktualizuje z API.
- Při chybách se zachovají neuložená data a aktivace/deaktivace nezmění lokální stav falešně na úspěch.
- Ochrana proti dvojímu odeslání a loading stav fungují u ověření i aktivace.
- Toleruj chybějící volitelná pole odpovědi vyhodnocení.
- Přidej pokrytí validačních a stávacích UI scénářů odpovídající testovacímu frameworku aplikace.

## Mimo rozsah

- Spouštění workflow mimo její automatický plán.
- Zobrazení a správa historie workflow běhů.
- Monitoring workerů.
- Editace dalších typů akcí než `create_task`.
- Vytváření nových podmínek či typů na backendu.
- Změna backend API, pokud si její potřebu nevyžádá konkrétní technická překážka; případnou potřebu nejprve popiš a dohodni.