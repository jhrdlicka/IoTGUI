# Technická architektura aplikace IoTGUI

## 1. Účel dokumentu

Tento dokument popisuje aktuální architekturu aplikace IoTGUI: hostování, webový klient, rozdělení obrazovek, datový model, REST komunikaci, autentizaci a asynchronní aktualizace přes SignalR. Popis vychází z aktuálního zdrojového kódu a rozlišuje aktivní mechanismy od historických či neúplně zapojených částí.

## 2. Přehled architektury

IoTGUI je hybridní aplikace se dvěma hlavními částmi:

1. **ASP.NET Core 3.1 host**
   - slouží statické soubory AngularJS klienta ze složky `wwwroot`,
   - poskytuje pomocné lokální endpointy `/api/Configuration/ConfigurationData` a `/WeatherForecast`,
   - poskytuje Swagger a SPA fallback,
   - neobsahuje hlavní doménový CRUD backend.

2. **AngularJS SPA klient**
   - běží v jediném `<body ng-app="myApp">`,
   - načítá doménová data z odděleného API určeného konfigurací `ApiAddress`,
   - drží sdílený stav v `$rootScope`,
   - přijímá změny z REST API přes `$http` a inkrementální změny přes SignalR,
   - renderuje hlavní routy, vnořené obrazovky a modální dialogy.

V produkci je adresář `wwwroot` hostován na `https://hrdlicky.eu/`, zatímco produkční datové API je konfigurováno jako `https://hrdlicky.eu/IoTAPI/`.

```text
Prohlížeč
  |
  |-- statické HTML/CSS/JS --> ASP.NET Core IoTGUI
  |                              https://hrdlicky.eu/
  |
  |-- REST + autentizace ------> samostatné IoTAPI
  |                              https://hrdlicky.eu/IoTAPI/
  |
  +-- SignalR -----------------> IoTAPI /ServerUpdateHub
```

## 3. Serverová část a hostování

### 3.1 Projekt

- SDK: `Microsoft.NET.Sdk.Web`
- cílový framework: `netcoreapp3.1`
- hosting model: `OutOfProcess`
- runtime pro publish: `win-x64`
- globálně požadované .NET SDK: `3.1.426`, `rollForward: latestPatch`

Vstupní bod je `Program.cs`, který používá standardní Generic Host a `Startup`.

### 3.2 Middleware a služby

`Startup.cs` registruje:

- MVC controllers přes `AddControllers()`,
- Swagger přes `AddSwaggerGen()` a Swagger UI,
- SPA statické soubory s kořenovým adresářem `wwwroot`.

Pipeline je nastavena v pořadí:

1. developer exception page nebo production exception handler,
2. HTTPS redirect,
3. routing,
4. authorization,
5. MVC endpoints,
6. Swagger,
7. SPA statické soubory,
8. SPA fallback.

HTML soubory mají v middleware nastaveny hlavičky proti cachování:

- `Cache-Control: no-store, no-cache, must-revalidate`
- `Pragma: no-cache`
- `Expires: 0`

### 3.3 Lokální controllers

#### `ConfigurationController`

Endpoint:

```text
GET /api/Configuration/ConfigurationData
```

Vrací:

- `ApiAddress` – základní URL doménového IoTAPI,
- `CLIENT_ID` – Google client ID,
- `API_KEY` – volitelný klíč.

Hodnoty pocházejí z environment-specific configuration souborů. Produkční `ApiAddress` je `https://hrdlicky.eu/IoTAPI/`.

#### `WeatherForecastController`

Obsahuje ukázkový endpoint `/WeatherForecast` a ping. Není součástí hlavního IoT datového modelu. Aktuální weather obrazovka používá samostatně veřejné OpenWeather API, nikoli tento controller.

### 3.4 Publish a cache busting

Publikace používá MSDeploy profil `Properties/PublishProfiles/IISProfile.pubxml`:

- cílový IIS site: `www.hrdlicky.eu`,
- server: AspOne MSDeploy endpoint,
- self-contained publish pro `win-x64`,
- `SkipExtraFilesOnServer = true`,
- app-offline režim během publish.

V `IoTGUI.csproj` je target `UpdateCacheBustVersion`, který před publish nahradí všechny query parametry `?v=<číslo>` v `wwwroot/index.html` aktuálním UTC časem. Tím se invalidují cache pro JavaScript soubory.

HTML templates jsou mimo `index.html` verzovány buď query parametrem na konkrétní URL, nebo serverovými no-cache hlavičkami.

## 4. Bootstrap AngularJS aplikace

### 4.1 Vstupní HTML

`wwwroot/index.html`:

- definuje Angular aplikaci `ng-app="myApp"`,
- načte stále používanou Bootstrap 3 / AngularJS 1.4 infrastrukturu,
- vloží společný header přes `ng-include`,
- vloží routovanou stránku přes `ng-view`,
- vloží společný footer,
- načte `app.js`, modelové/view JavaScript soubory, Plotly, Toastr a SignalR klienta.

### 4.2 Modul a globální inicializace

Modul:

```javascript
angular.module('myApp', ['ngRoute', 'ngCookies', 'ui.bootstrap'])
```

`app.run()` inicializuje globální infrastrukturu na `$rootScope`:

- formáty data a času,
- normalizaci ISO timestampů z API,
- globální seznamy dat,
- seznamy výběrů podle `listid`,
- autorizaci,
- deferred promise pro připravenost `ApiAddress`,
- lazy inicializaci SignalR,
- načtení konfigurace.

API routy používají resolve `apiConfigurationReady`. To zajišťuje, že se jejich controllery neinstancují dříve, než je načten `ApiAddress`.

### 4.3 Hlavní routy

| Route | Controller | Šablona | Funkce |
|---|---|---|---|
| `/` | `mainController` | `main.html` | login/logout a základní dashboard |
| `/iot_devices` | `iot_devicecontroller` | `iot_devicesgui.html` | hlavní seznam zařízení |
| `/iot_samples` | `iot_samplecontroller` | `iot_samplesgui.html` | samostatný seznam vzorků |
| `/iot_tasks` | `iot_taskcontroller` | `iot_tasksgui.html` | samostatný seznam úloh |
| `/administration/tariff-schedule` | `iotTariffScheduleController` | `iot_tariffgui.html` | ruční správa denního NT/VT kalendáře (výchozí EAN z konfigurace + volitelný override) |
| `/lights` | `iot_deviceparkingspotcontroller` | `iot_lightsparking.html` | ovládání parkovacích světel |
| `/ker_reftabs` | `ker_reftabcontroller` | `ker_reftabsgui.html` | číselníky |
| `/ker_references` | `ker_referencecontroller` | `ker_referencesgui.html` | položky číselníků |
| `/fetch` | `fetchDataController` | `fetch-data.html` | počasí z OpenWeather |

## 5. Organizace klientského kódu

Aplikace používá ve všech hlavních doménách podobný souborový vzor:

```text
view + controller + model service
```

Například pro zařízení:

- `wwwroot/views/iot_devicesgui.html` – markup seznamu a detailu,
- `wwwroot/views/iot_devicesgui.js` – model service `model_iot_device`, list controller, edit controller a lights controller,
- REST endpoint `api/iot_device` – externí IoTAPI.

Stejný základní vzor používají:

- `iot_sample`,
- `iot_task`,
- `iot_tariff` (tarifní kalendář NT/VT),
- `ker_reftab`,
- `ker_reference`.

Každý model service je připojen na AngularJS modelovou službu a současně zapisuje svůj stav a veřejné metody na `$rootScope`. Například:

```text
$rootScope.iot_devices
$rootScope.model_iot_device.loaded
$rootScope.model_iot_device.loading
$rootScope.model_iot_device.loadData()
$rootScope.model_iot_device.loadRecord()
$rootScope.model_iot_device.save()
$rootScope.model_iot_device.delete()
```

Tento způsob umožňuje sdílet stejná data mezi více aktivními controllers, vnořenými obrazovkami a modaly.

## 6. Datové kolekce a graf objektů

### 6.1 Zdrojové REST objekty

API vrací entity s cizími klíči, například:

```json
{
  "id": 26728132,
  "deviceid": 185,
  "calendardayid": 2399,
  "timestamp": "2026-12-22T19:50:00.065322Z",
  "value": 70.0
}
```

Frontend po importu doplňuje pomocné vlastnosti pro UI a vztahy. Jejich názvy typicky začínají `x`:

- `xdevice` – objekt zařízení,
- `xmasterdevice` – nadřazené zařízení,
- `xsubdevices` – pole podřízených zařízení,
- `xsamples` – vzorky zařízení,
- `xtasks` – úlohy zařízení,
- `xreftab` – číselník nadřazený položce,
- `xreferences` – položky číselníku,
- `xlastsample` – nejnovější sample zařízení,
- `xlasttask` – poslední naplánovaná úloha,
- `timestamptime`, `scheduledtime`, `acceptedtime`, `completedtime` – JavaScript `Date` pro zobrazení.

### 6.2 Indexování vztahů

Po načtení celé kolekce model zavolá `postImport()` pro každý prvek a nastaví jeho `index` v původním poli.

Poté vytvoří vztahové odkazy podle cizích klíčů:

```text
iot_sample.deviceid ------> iot_devices.id
					'---> sample.xdevice
					'---> device.xsamples[]

iot_task.deviceid --------> iot_devices.id
					'---> task.xdevice
					'---> device.xtasks[]

iot_device.masterdeviceid -> iot_devices.id
					'---> device.xmasterdevice
					'---> master.xsubdevices[]

ker_reference.reftabnm ---> ker_reftabs.reftabnm
					'---> reference.xreftab
					'---> reftab.xreferences[]
```

Indexování je oboustranné: dítě má objektový odkaz na rodiče a rodič drží pole potomků. To vytváří objektový graf s cyklickými referencemi.

### 6.3 Cyklus načtení závislých modelů

`iot_device` je kořenovou doménou pro `iot_sample` a `iot_task`:

1. controller spustí `loadData(false)`,
2. model použije dříve načtená data, pokud `loaded === true`,
3. jinak načte `GET api/iot_device`,
4. nastaví index a vazbu master/subdevice,
5. vyhlásí event `model_iot_device.loaded`,
6. spustí načtení samples a tasks.

Samples a tasks mohou být načteny také samostatně. Pokud devices nejsou ještě připravena, poslouchají `model_iot_device.loaded` a po jeho vyhlášení propojí své entity s zařízeními.

Analogicky `ker_reference` čeká na `model_ker_reftab.loaded`, protože potřebuje číselníky k vytvoření `xreftab` a `xreferences`.

### 6.4 Flags `loaded` a `loading`

Každý model používá:

- `loaded` – data byla úspěšně načtena,
- `loading` – požadavek právě běží.

Při `pForce === false` se načtení obvykle vynechá, pokud model už byl načten. Při `pForce === true` se kolekce nastaví znovu a model resetuje příslušné klientské vztahy před refetchem.

### 6.5 Serializace při zápisu

CRUD save operace vytvářejí kopii `angular.copy(container)` a před odesláním:

- odstraní pomocné `x...` objekty,
- převedou cizí objekt na ID,
- převedou JavaScript `Date` přes `toJSON()` na ISO UTC,
- odstraní cyklické odkazy vlastním replacerem v `JSON.stringify`,
- odešlou `PUT` pro existující ID nebo `POST` pro novou entitu.

Tím se zabrání serializaci klientského grafu, který obsahuje parent/child cykly.

## 7. Práce s časem

Backendové timestampy mohou mít mikrosekundy, například:

```text
2026-12-22T19:50:00.065322Z
```

JavaScript Date standardně pracuje jen s milisekundami. `parseApiDate()` proto:

1. trimuje vstup,
2. rozpozná ISO datum/čas se zlomkem sekund,
3. zkrátí nebo doplní zlomek na tři číslice,
4. zachová explicitní timezone nebo doplní `Z`,
5. vytvoří platný JavaScript `Date`,
6. vrátí `null` pro neplatnou hodnotu.

Samples používají `timestamp -> timestamptime`. Tasks používají převody:

- `scheduled -> scheduledtime`,
- `accepted -> acceptedtime`,
- `completed -> completedtime`.

View následně používá Angular `date` filtr a globální formáty `$rootScope.dateFormat`, `timeFormat`, `precisetimeFormat` a `datetimeFormat`.

## 8. Obrazovky a jejich vnořování

### 8.1 Hlavní routa

Hlavní route se renderuje do `ng-view`. Controller vytváří novou scope a má přímý přístup ke globálním datům v `$rootScope`.

### 8.2 Vnořené taby

Aplikace neumí pouze přepínat celé route. V rámci detailních tabů vytváří nové samostatné controllers přes `ng-include`:

```text
Devices
  |-- graph tab
  |-- Subdevices -> iot_devicesgui.html + iot_devicecontroller
  |-- Samples    -> iot_samplesgui.html + iot_samplecontroller
  +-- Tasks      -> iot_tasksgui.html  + iot_taskcontroller

Reference Tables
  +-- Reference -> ker_referencesgui.html + ker_referencecontroller

Reference table edit modal
  +-- Reference items -> ker_referencesgui.html + ker_referencecontroller
```

Podmínka `parentControllerName != 'iot_devicecontroller'` pro subdevices blokuje nekonečné rekurzivní vnořování zařízení do zařízení.

### 8.3 Detekce rodičovského controlleru

Každý list controller obsahuje `setparent()`. Tato funkce prochází nadřazené scopes a hledá scope s `controllerName`. Výsledek se ukládá jako:

- `$scope.parent`,
- `$scope.parentControllerName`.

Podle typu rodiče child controller automaticky změní filtr:

- `SELECTED` – zobrazí jen vazby vybraného rodiče,
- `SELECTED+` – zobrazí vybrané vazby a nevázané entity,
- `ALL` – zobrazí celou kolekci,
- `NULL` – zobrazí jen nevázané entity.

Například vnořený seznam samples/tasks může tak zobrazovat jen data pro právě vybraná zařízení v nadřazeném seznamu.

### 8.4 Reuse v modalech

Stejné list templates jsou použity ve dvou režimech:

- `mode = list` – běžná routovaná obrazovka,
- `mode = select` – lookup modal pro výběr entity.

Obecná funkce `entitySelect(entity, multilineallowed)` dynamicky otevře:

```text
views/{entity}sgui.html
{entity}controller
```

Modal vrací přes promise vybrané řádky. Používá se například při:

- přiřazení child zařízení k master zařízení,
- přiřazení sample/task k zařízení,
- výběru reference tab pro reference item.

Detailové modaly používají `iot_deviceedit.html`, `ker_reftabedit.html` a `ker_referenceedit.html`. Pro samples/tasks kód očekává dynamické `iot_sampleedit.html` a `iot_taskedit.html`, ale tyto soubory aktuálně v adresáři `partials` nejsou. Příslušné edit cesty jsou tedy v současném stromu neúplné.

### 8.5 Výběr řádků

Služba `multiline` registruje pro každý controller unikátní `listid` a globální pole `$rootScope.selectedRowsIndexes[listid]`.

Podporuje:

- jednoduchý klik,
- Ctrl-click pro toggle,
- Shift-click pro rozsah,
- autorizaci vícenásobného výběru přes `multilineallowed`.

Výběr ukládá dvojici `{ index, id }`. Při změně pořadí nebo smazání objektů funkce `checkSelectedRows()` přes ID najde nový index nebo výběr odstraní. Tím se výběr stává odolnější vůči změnám kolekce.

## 9. REST komunikace

REST požadavky jsou realizovány přes Angular `$http` a používají `withCredentials: true`, protože IoTAPI autentizuje session cookie.

### 9.1 Základní endpointy

| Entita | Operace |
|---|---|
| Device | `GET /api/iot_device`, `GET /api/iot_device/{id}`, `PUT`, `POST`, `DELETE` |
| Sample | `GET /api/iot_sample`, `GET /api/iot_sample/{id}`, `DELETE`, doplňující `GET /api/iot_sample/devicecodedate/{code}/{from}/{to}` |
| Task | `GET /api/iot_task`, `GET /api/iot_task/{id}`, `PUT`, `POST`, `DELETE` |
| Device command | `POST /api/iot_task/switchon/{code}`, `POST /api/iot_task/switchoff/{code}` |
| Reference table | `GET /api/ker_reftab`, item GET, `PUT`, `POST`, `DELETE` |
| Reference item | `GET /api/ker_reference`, item GET, `PUT`, `POST`, `DELETE` |
| Authorization | `GET /api/TestAuthorize` |

### 9.2 Odpovědnost REST versus SignalR

REST je autoritativní kanál:

- získává úplné kolekce,
- získává konkrétní záznam po změně,
- zapisuje data,
- načítá doplňkové rozsahy samples.

SignalR je invalidation/notification kanál. Zpráva obsahuje zejména typ operace a ID, nikoli kompletní nový záznam. Frontend proto po `insert`/`update` typicky zavolá REST `GET /{id}` a až poté aktualizuje model.

## 10. Autentizace

### 10.1 Serverová session

Google Login je zpracován externím IoTAPI endpointem:

```text
GET /IoTAPI/account/google-login?redirectUrl=...
```

Po návratu do klienta má samostatné IoTAPI session cookie. Požadavky `$http` mají proto `withCredentials: true`.

### 10.2 Lokální UI stav

Frontend navíc drží marker `iotgui_auth` v `localStorage` s expirací 30 dnů. Tento marker:

- řídí zobrazení navigace a login/logout tlačítek,
- není nahrazení serverové session,
- může být dočasně v rozporu se skutečným stavem cookie.

Při startu, pokud marker neexistuje, se stav ověřuje přes `/api/TestAuthorize`. HTTP interceptor při `401` nebo `403` z URL obsahující `/IoTAPI/` smaže lokální marker a přepne `isAuthorized` na `false`.

Test autorizačního endpointu, výpadek session a uložený marker jsou proto tři samostatné úrovně, které je nutné vyhodnotit odděleně.

## 11. Asynchronní práce se SignalR

### 11.1 Připojení a životní cyklus

Společná služba `serverUpdateHub` je lazy singleton uložený v `$rootScope`.

Inicializuje spojení:

```text
https://hrdlicky.eu/IoTAPI/ServerUpdateHub
```

Konstrukce používá:

```javascript
new signalR.HubConnectionBuilder()
	.withUrl(ApiAddress + 'ServerUpdateHub')
	.configureLogging(signalR.LogLevel.Warning)
	.build();
```

SignalR spojení není založeno přímo při startu stránky. Spustí se až při prvním `loadData()` některého modelu, který potřebuje live aktualizace.

### 11.2 Start a reconnect

Interní `start()`:

- ověří, že connection je v `Disconnected`,
- zavolá `connection.start()`,
- při chybě naplánuje další pokus za 5 s,
- po `onclose` naplánuje restart za 2 s.

`serverUpdateHubInit` chrání před vícenásobnou konstrukcí connection objektu. Funkce `reconnect` je vystavena pro ruční pokus, například při force refresh devices.

SignalR JavaScript klient má vlastní handshake/negotiate mechanismus. Aplikace používá klasické `withUrl(...)` a serverové session cookies musí být dostupné přes CORS/same-site konfiguraci IoTAPI.

### 11.3 Registrované události

Modely při načtení registrují jednotlivé eventy:

- `iot_device`,
- `iot_log`,
- `iot_sample`,
- `iot_task`,
- `ker_reftab`,
- `ker_reference`.

Před registrací vždy zavolají `connection.off(event)`, aby nepřibyly duplicitní handler flows. Poté registrují `connection.on(event, handler)`.

Globální event `broadcastMessage` slouží obecně pro logovací/informační zprávy.

### 11.4 Formát zprávy a zpracování

Obsluha očekává string, který se převede přes `JSON.parse`. Zpráva nese především:

- `operationtxt` – `insert`, `update` nebo `delete`,
- `id` – ID dotčeného záznamu.

#### Insert / update

1. Handler najde existující entitu podle `id`.
2. Pokud neexistuje, vloží placeholder `{ id: id }` do root kolekce.
3. U `update` neznámého záznamu se zapíše aplikační chyba; placeholder se přesto přidá.
4. Zavolá se modelové `loadRecord(index)`.
5. `loadRecord()` stáhne přes REST kompletní aktuální záznam `GET /{id}`.
6. Původní záznam je nahrazen odpovědí, znovu se zavolá `postImport()` a obnoví se vztahy.

#### Delete

1. Handler najde objekt podle ID.
2. U některých typů kontroluje, zda nemá závislé potomky.
3. Odebere objekt z root kolekce přes `splice`.
4. Přepočítá `index` všech následujících prvků.
5. Pro osvěžení UI někdy načte záznam na indexu 0; to však není výměna obsahu kolekce, pouze update flow.

### 11.5 Následná synchronizace pohledů

AngularJS controllers používají deep `$watchCollection` na root kolekce. Po změně pole, nahrazení záznamu nebo změně vztahů:

- se aktualizují pagination/filtered views,
- `multiline.checkSelectedRows()` přemapuje výběr,
- device graph sleduje změny samples a používá `Plotly.react()`.

To znamená, že SignalR handler nemusí ručně přepínat všechny views. Mutuje sdílený stav a watchers v jednotlivých otevřených views aplikují změnu.

### 11.6 Aktualizační posloupnost

Typický live update vyjde v této posloupnosti:

```text
IoTAPI změní databázový záznam
  -> server odešle SignalR event entity + operation + id
  -> frontend handler upraví nebo založí placeholder
  -> frontend stáhne GET entity/{id}
  -> frontend nahradí root záznam
  -> postImport() převede timestampy a obnoví vztahy
  -> Angular digest/watcher překreslí všechny aktivní pohledy
```

Lokální POST/PUT/DELETE operace po úspěchu současně nic ručně nepřidávají do root state. Data se do UI propisují až následným SignalR eventem a případným GETem. Tato strategie drží jeden autoritativní mechanismus, ale znamená, že bez funkčního SignalR spojení se úspěšný REST zápis nemusí okamžitě projevit v otevřeném UI.

### 11.7 Refresh versus realtime

Dvě paralelní cesty:

- **Full refresh** – vyprazdňuje kolekci, volá REST seznam a znovu indexuje celý graf.
- **Incremental refresh** – SignalR event + GET jednoho záznamu, pouze vyjmutí vložení či smazání jedné entity.

Full refresh může běžet pouze pokud model není `loading`. Incremental handlers nejsou koordinovány frontou s full refreshem; při současném běhu může vzniknout race mezi úplným loadem a jednotlivým record loadem.

### 11.8 Rizika a současné limity SignalR

1. **Pořadí inicializace handlerů**
   - handler se registruje ihned po `init()` a connection nemusí být ještě ve stavu `Connected`; SignalR klient handler registrace podporuje ještě před startem, takže to samo o sobě není problém.

2. **Omezená reconnect diagnostika**
   - chyby startu nejsou zobrazovány ani ukončovány, pouze se opakuje každých 5 s.

3. **Neexistence synchronizačního markeru**
   - po reconnectu klient nezažádá o změny z období výpadku. Spoléhá na nový full refresh; jinak může zmeškat eventy.

4. **Race full load vs. SignalR**
   - během načítání může přijít event před dokončením seznamu nebo před existencí parent entity.

5. **Race více record loadů stejného ID**
   - rychlé updates mohou vést k tomu, že starší HTTP odpověď přijde později než novější a přepíše data.

6. **Duplicitní eventy**
   - `off(event)` minimalizuje duplicitní handlery v jedné aplikaci, ale stejné zprávy server-side a více klientských řádku mohou vyžadovat idempotenci podle verze entity.

7. **Relace po update/delete**
   - model ručně odstraňuje starý prvek z `parent.xchildren`, ale pokud update změní rodiče, musí být nové vazby vytvořeny správným pořadím. Odstranění není všude atomicky provázeno s přepočtem `xlastsample`/`xlasttask`.

8. **Výpočet `xlastsample`/`xlasttask`**
   - nastavuje se při indexování, ale po delete nebo změně timestampu se staré hodnoty všude přepočítávat nemusejí.

9. **Auth během reconnectu**
   - SignalR spojení může skončit kvůli expirované cookie. Klient má retry, ale automaticky obnovu identity/negotiate po Google loginu neřídí explicitně.

10. **Smazání kolekce**
	- pokud se poslední položka smaže, root kolekce může být `null`; handlery čekají pole a incremental insert pak není vždy bezpečný bez převedení `null` na `[]`.

11. **Paměť a subscriptions**
	- některé scopes registrují globální watchers/listeners přes `$rootScope`; bez explicitního deregistrace mohou přežít zaniklý nested controller.

## 12. UI aktualizace a grafy

Devices view používá Plotly pro samples vybraných zařízení. Osa X se čte z `xsamples.timestamptime`, osa Y z `value`.

Změnu globálních `iot_samples` sleduje deep watch. Při update SignalR:

- se získá nové pole samples,
- watcher zavolá `refreshdetail(true)`,
- Plotly používá `react()` k překreslení bez destruktivní vytvoření grafu.

Button `Prev day` načte další data pomocí endpointu `devicecodedate/{code}/{from}/{to}`. Vrácené záznamy se slučují do existující root kolekce podle ID a poté indexují k zařízení.

## 13. Číselníky

`ker_reftab` a `ker_reference` jsou datově řízený mechanismus pro popisky hodnot. `ker_reference` service poskytuje:

- `kerReftabGetList(reftabnm)` – seznam `{ Value, Text }` do selectu,
- `kerReftabGetNameByNM(reftabnm, namenm)` – text k internímu kódu,
- `kerReftabGetByNM(...)` – helper pro získání položky.

Používají se například pro:

- typ zařízení,
- kategorii zařízení,
- jednotku měření,
- lokaci,
- stav tasku.

`ker_reference` se aktivně inicializuje přes závislosti service `ker_reference` a volání `kerReftabInit()`. Reference data se proto často načítají jako podpůrná data i mimo explicitní administrační obrazovku.

## 14. Chybové a známé neúplné části

Aktuální aplikace obsahuje několik historických nebo neúplných míst:

- `iot_sample.save()` je voláno UI kódem, ale v současném model service není definováno.
- UI controller generuje templates `iot_sampleedit.html` a `iot_taskedit.html`, ale soubory neexistují.
- calendar day část modelu (`iot_calendarday`, `indexCalendarday`) je připravena v komentářích, ale nemá dokončenou implementaci.
- některé části controllerů obsahují globální proměnné bez `var`/`let`, což může vytvářet window-level state,
- chybové stavy jsou často zastoupeny toastem a konzolí, nikoli jednotným state objektem v UI,
- parent/child logika spoléhá na interní strukturu Angular scopes a počet watcherů,
- v tabulkách může být počet sloupců v `<thead>` odlišný od datových `<td>` kvůli action buněk a value/unit buněk,
- Weather stránka používá hardcoded OpenWeather app ID a volá zastaralou One Call URL strukturu,
- `WeatherForecast` model/controller je pouze scaffold,
- přímo v aplikaci je stále mnoho komentovaného nebo neaktivního původního kódu.

## 15. Shrnutí datového toku

### Start aplikace

```text
index.html
  -> Angular bootstrap
  -> app.run()
  -> GET /api/Configuration/ConfigurationData
  -> resolve routes
  -> controller
  -> service model loadData()
  -> GET IoTAPI collection
  -> postImport + vztahové indexování
  -> render ng-view / ng-include / modal
```

### REST zápis

```text
UI modal/list controller
  -> angular.copy
  -> odstranění x... relací
  -> Date -> ISO
  -> JSON bez cyklů
  -> POST/PUT/DELETE
  -> úspěšnou response frontend neaplikuje přímo
  -> očekává SignalR event
```

### SignalR aktualizace

```text
model loadData()
  -> serverUpdateHub.init()
  -> register entity handler
  -> SignalR insert/update/delete
  -> JSON.parse message
  -> update -> GET /entity/{id}
  -> replace root object
  -> postImport/index
  -> Angular watchers refresh UI
```

## 16. Doporučený další vývoj architektury

Před významnější rozšiřováním je vhodné:

1. sjednotit modelové služby tak, aby vracely promises místo přímé manipulace `$rootScope`,
2. zavést jednu čekací vrstvu pro inicializaci konfigurace a API session,
3. po SignalR reconnect provést full reconciliation relevantních kolekcí,
4. přidat version/updated_at do SignalR zpráv a ignorovat starší responses,
5. nahradit marker v localStorage skutečným kontrolovaným auth stavem z API,
6. přidat deduplikaci a frontu pro signal/update requests,
7. centralizovat cleanup subscriptions a `$rootScope` listeners při destrukci scope,
8. explicitně spravovat `xlastsample` a `xlasttask` po update/delete,
9. doplnit chybějící templates a sample save funkci, nebo odstranit mrtvá volání,
10. zvážit migraci z AngularJS 1.4 a ASP.NET Core 3.1 na podporované verze,
11. odstranit tajné hodnoty a client-side API klíče z kódu/konfigurace a rotovat již zveřejněné hodnoty,
12. doplnit automatické testy pro async pořadí konfigurace, REST, SignalR reconnect a synchronizaci relací.
