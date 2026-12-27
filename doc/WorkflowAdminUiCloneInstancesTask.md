# Zadání: parametrizované vytváření instancí workflow

## Cíl

Rozšiř workflow administraci o možnost vytvořit z existující workflow novou samostatnou instanci pro jiné zařízení. Typický případ je jedna workflow logika „vypni zařízení po určité době“, která se liší pouze:

- zdrojovým zařízením,
- cílovým zařízením,
- dobou platnosti podmínky (`durationSeconds`),
- názvem a popisem instance.

Každá vytvořená instance musí být nezávislá entita s vlastním stavem, transition state, cooldownem, historií a aktivací.

## Backend API

### Vytvoření klonu

```http
POST /api/workflows/{id}/clone
Content-Type: application/json
```

Request:

```ts
type WorkflowCloneRequest = {
  name: string;
  description?: string | null;
  enabled?: boolean;
  intervalSeconds?: number;
  timezone?: string;
  conditionKey?: string;
  deviceCode?: string;
  durationSeconds?: number;
  actionIndex?: number;
  targetDeviceCode?: string;
  command?: string;
};
```

Odpověď `201 Created` vrací novou workflow se samostatným `id` a `definitionjson`.

Chyby:

- `400` – chyba validace, odpověď `{ "error": "..." }`,
- `401`/`403` – chybí oprávnění `SystemAdministrator`,
- `404` – zdrojová workflow neexistuje.

### Výchozí hodnoty backendu

- `enabled` je defaultně `false`,
- `conditionKey` je defaultně `condition-1`,
- `actionIndex` je defaultně `0`,
- `intervalSeconds` se bez zadání převezme ze zdroje,
- `timezone` se bez zadání převezme ze zdroje,
- `description` se bez zadání převezme ze zdroje,
- `command` se bez zadání přebírá ze zdrojové akce,
- pokud změněné `deviceCode` odpovídá původnímu `targetDeviceCode` a `targetDeviceCode` není explicitně zadáno, backend automaticky nastaví cíl akce na nové zařízení.

Příklad:

```json
{
  "name": "Switch Timeout – pracovna",
  "description": "Vypnutí zásuvky v pracovně po 30 sekundách.",
  "enabled": false,
  "conditionKey": "condition-1",
  "deviceCode": "HA.switch.pracovna_switch",
  "durationSeconds": 30,
  "actionIndex": 0,
  "command": "SWITCH OFF"
}
```

Zdrojová workflow se nikdy nemění.

## Umístění v UI

Na detailu/listu workflow přidej akci **Vytvořit instanci** nebo **Klonovat pro zařízení**.

Akci zobraz u každé workflow, ale nezaměňuj ji s běžnou možností „Upravit workflow“. Dialog musí jasně říct, že vznikne samostatná workflow entita.

## Formulář vytvoření instance

### Povinná pole

1. Název instance
2. Zdrojové zařízení (`deviceCode`)
3. Doba platnosti (`durationSeconds`)
4. Cílové zařízení akce (`targetDeviceCode`), pokud formulář nerozlišuje automatický režim

### Volitelná pole

- popis,
- command,
- interval vyhodnocení,
- časové pásmo,
- aktivovat ihned.

Výchozí hodnoty načti ze zdrojové workflow:

- název navrhni jako `{původní název} – {human readable zařízení}`,
- `durationSeconds` předvyplň z podmínky,
- `deviceCode` ponechej prázdné nebo vyžaduj výběr jiného zařízení,
- `targetDeviceCode` předvyplň stejnou hodnotou jako `deviceCode`, protože většina instancí ovládá stejné zařízení,
- `command` předvyplň ze zvolené akce,
- `enabled` defaultně `false`.

### Výběr podmínky a akce

Zdroj může obsahovat více podmínek nebo akcí. Pro první implementaci:

- zobraz výběr podmínky pouze tehdy, pokud zdroj má více než jednu podmínku,
- vybranou podmínku odešli jako `conditionKey`,
- zobraz výběr akce pouze tehdy, pokud zdroj má více než jednu akci,
- vybranou akci odešli jako `actionIndex`.

Pokud zdroj má jedinou podmínku/akci, použij jejich hodnoty automaticky a netlač uživatele na výběr.

Pro parametrický dialog povol pouze podmínky typu `sample_duration`, případně zobraz neparametrizovatelné podmínky jen informativně. Pokud vybraná podmínka nemá `durationSeconds`, zablokuj vytvoření instance a vysvětli proč.

Akce v první fázi podporují pouze `create_task`.

## Validace na klientovi

Zastav submit, pokud:

- název je po trim prázdný,
- `deviceCode` není vybrán,
- `durationSeconds` není celé číslo >= 1,
- `intervalSeconds` je zadán a je < 5,
- `conditionKey` neexistuje ve zdroji,
- `actionIndex` není platným indexem,
- `targetDeviceCode` je prázdný,
- `command` je prázdný.

Zobraz chyby u příslušných polí a souhrn nahoře.

Po změně zařízení:

- když uživatel cílové zařízení ještě ručně neupravoval, aktualizuj `targetDeviceCode` společně s `deviceCode`;
- po ruční změně cíle již tento automatický sync nevynucuj.

## Pracovní tok po vytvoření

1. Proveď lokální validaci.
2. Zavolej `POST /api/workflows/{sourceId}/clone` s `enabled: false`, i když uživatel zvolil aktivaci ihned.
3. Po `201` přidej novou workflow do seznamu/cache.
4. Otevři detail nové instance nebo přesměruj do editoru se stavem „Vypnuto – čeká na ověření“.
5. Nabídni akci **Ověřit workflow** přes existující `/evaluate` s `dryRun: true`.
6. Tlačítko aktivace povol až po úspěšném ověření aktuálně uložené verze.
7. Aktivaci prováděj samostatným `PUT /api/workflows/{id}/enable`; neproposílej novou instanci jako `enabled: true` pouze v clone requestu, pokud uživatel chce bezpečný proces validace před aktivací.

Pokud workflow zatím nemá implementovanou kontrolu aktivace po validaci, stále vytvoř klon jako vypnutý a zobraz výrazné upozornění, že musí být ověřen a aktivován ručně.

## Přehled vytvořených instancí

Na stránce správy workflow zobraz:

- název,
- zařízení z relevantní podmínky,
- dobu `durationSeconds`,
- cílové zařízení,
- command,
- stav Aktivní/Vypnuto,
- interval.

Pokud lze ze struktury zdrojové workflow určit skupinu instancí, seskupení použij pouze jako prezentační; backend aktuálně nemá vazbu šablona–instance. Nevytvářej falešný vztah nebo nový stav, který API nepodporuje.

## Chování při chybách

- `400 { error }`: zachovej všechna zadaná data a zobraz backend detail.
- `401`/`403`: zobraz oprávněnostní chybu a neodesílej request znovu automaticky.
- `404`: zdroj byla mezitím smazána; nabídni obnovení seznamu.
- Síťová chyba/timeout: nezavírej dialog ani nemaž formulář.
- Pokud server při chybě klon mohl vytvořit, neprováděj automatický retry; nejprve uživateli nabídni obnovení seznamu a kontrolu nové instance.

## Technické požadavky

- Použij stávající HTTP klient, autentizaci, toast/notifikace a designový systém.
- Parsuj `definitionjson` defensivně; poškozená zdrojová definice nesmí shodit dialog.
- Přidej typy pro raw API odpověď a interní workflow model.
- Odděl klonovací payload builder a validaci do testovatelných čistých funkcí.
- Zakáž dvojitý submit.
- Nepoužívej `any` bez odůvodnění.
- Po `201` načti novou workflow z autoritativního endpointu `GET /api/workflows/{id}`.
- Neprováděj žádný zápis přímo do JSON definice backendu mimo clone endpoint.

## Testovací scénáře

1. Zdroj s jednou `sample_duration` podmínkou se automaticky předvyplní.
2. Změna `deviceCode` automaticky změní cílové zařízení, dokud ho uživatel ručně neupravil.
3. Nový klon zachová `intervalSeconds`, `timezone`, command a ostatní původní části.
4. `durationSeconds` se změní pouze ve vybrané podmínce.
5. Backend request obsahuje explicitní `enabled: false`.
6. Po vytvoření se zobrazí nová workflow s vlastním ID a původní workflow zůstane nezměněna.
7. `durationSeconds: 0` je odmítnuto.
8. `actionIndex` mimo rozsah je zachycen před submittem.
9. Backend `400` zobrazí detail a zachová formulář.
10. Dvojklik nevytvoří dva klony.
11. Neplatný `definitionjson` zobrazí neblokující chybu bez white-screen.
12. Nový klon vede do ověření dry-run a před ním není aktivovatelný.

## Akceptační kritéria

- Uživatel může ze zdrojové workflow vytvořit novou instanci pro jiné zařízení v jediném formuláři.
- Lze změnit dobu platnosti nezávisle pro každou instanci.
- Nová instance se standardně vytvoří vypnutá a musí projít ověřením před aktivací.
- Zdrojová workflow a ostatní instance se nezmění.
- Chybné nebo neúplné parametry se zamítnou před submittem.
- Chyba backendu neztratí vstupní data a nevytvoří falešný lokální úspěch.
- Při více podmínkách/akcích je jednoznačně vybráno `conditionKey`/`actionIndex`.
- Jsou doplněny testy payload builderu, validace a klíčových API stavů odpovídající testovacímu frameworku aplikace.

## Mimo rozsah

- Šablonová entita workflow v databázi.
- Přímé sdílení jedné workflow instance mezi více zařízeními.
- Vytváření skupiny instancí hromadným CSV/importem.
- Přidávání nových typů podmínek a akcí.
- Změna backend clone endpointu, pokud není objeven skutečný kontraktní problém.