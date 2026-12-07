# GLPI Frontend — ServiceDesk

Een zelfstandige, responsive webinterface voor GLPI 11. De frontend gebruikt uitsluitend de **High-Level REST API v2**. Geen legacy API, geen directe MariaDB-verbinding en geen wijzigingen aan GLPI-core. De backend voert verzoeken uit met het OAuth-token van de aangemelde GLPI-gebruiker.

## Versie 0.2.1 — Operations Center en selfservice

- **Beheerwerkruimte:** voor GLPI-profielen met de centrale interface. Ticketwachtrij, aparte modules voor problemen, wijzigingen, terugkerende tickets, projecten, contracten, leveranciers, licenties, budgetten, documenten, gebruikers, groepen, entiteiten, profielen en andere resources. Begrensde create/update-acties waar ondersteund; de overige modules zijn raadpleegbaar.
- **Selfserviceportaal:** voor GLPI-profielen met de helpdeskinterface (en onbekende interfaces). Eigen beschikbare tickets, nieuwe meldingen, publieke reacties, kennisbank en toegewezen middelen. Ticketgoedkeuringen alleen waar GLPI toegang verleent; beheeracties zijn server-side afgeschermd.
- **Dashboard:** live KPI's, status- en assetgrafieken, recente tickets, werkvoorraad en snelkoppelingen. Widgets individueel aan/uit, volgorde en breedte aanpassen. Indeling en thema worden lokaal per GLPI-gebruikers-ID en profiel opgeslagen; geen wachtwoorden/tokens in browseropslag.
- **Assetbeheer:** categorieën werkplekken, infrastructuur en software/voorraad, plus dynamische custom assettypen. Detailkaarten, hardware, software, OS, antivirus, virtuele machines, verbindingen, financieel tabblad. Basisgegevens toevoegen/bewerken.
- **Tickets:** reacties, interne notities, oplossingen, statuswijzigingen, betrokkenen, taken met tijdregistratie, en goedkeuringsaanvragen/besluiten waar GLPI dat toestaat.
- **Kennisbank:** raadplegen en (centraal profiel) artikelen aanmaken/bewerken.
- Responsieve navigatie en licht/donker thema; OAuth Code + PKCE, sessiecookie en CSRF-bescherming blijven behouden.

Statusfilters gebruiken het geneste GLPI-veld `status.id`; lege statussen tellen als nul. De test controleert een verdeling van drie tickets over afzonderlijke statussen.

### Grenzen

Dit is een pilot op GLPI High-Level API v2.3 (broncode 11.0.14). De actieve GLPI-interface bepaalt de werkruimte, niet een lokaal e-mailadres of vrij instelbare rol. GLPI blijft voor alle acties de rechten en entiteit bepalen; centrale profielen kunnen per module beperkte rechten hebben. Een GLPI-weigering wordt getoond in de UI. Profiel/entiteit wisselen doet men voorlopig in GLPI zelf; de frontend biedt geen lokale privilege-escalatie.

De code is geen volledige vervanging van alle beheer- en configuratieschermen van GLPI. Basisformulieren zijn bewust beperkt; geen bulkacties, verwijderfuncties, bijlagen/upload, alle custom velden, volledige planning, volledige profielconfiguratie, remote monitoring/RMM of Graph-reserveringen. De grafieken zijn momentopnamen van GLPI-data, geen historische monitoringmetingen. Sommige endpoints kunnen per installatie of profiel niet beschikbaar zijn. Test met echte centrale én selfserviceaccounts voordat productiegegevens toegankelijk worden gemaakt. Het bestaande OAuth-client-ID, secret en Compose-configuratie blijven hetzelfde.

## 1. OAuth-client in GLPI

1. Open **Setup → OAuth Clients** (Configuration → OAuth Clients).
2. Maak een client aan, bijvoorbeeld `ServiceDesk`.
3. Sta de grant **Authorization Code** toe en scopes `api` en `user`.
4. Registreer de redirect URI exact: `http://glpi-host:8096/auth/callback` (vervang de hostname door het adres waarmee je frontend werkelijk wordt geopend). Gebruik HTTPS voor productie.
5. Kopieer client-ID en client-secret naar een lokale `.env`. Commit deze nooit.
6. Controleer onder `/api.php/doc` of de High-Level API 2.3 beschikbaar is. De oudere REST API hoeft niet aan te staan.

De gebruiker wordt naar GLPI gestuurd om in te loggen en toestemming te geven. Als GLPI al Entra SSO gebruikt, kan die bestaande GLPI-aanmeldroute worden benut; dat is geen automatische Entra-configuratie.

## 2. Docker Compose

Clone de repository op je Docker-host:

```bash
git clone https://github.com/NelisVanWijk/glpi-frontend.git
cd glpi-frontend
cp .env.example .env
# Wijzig de lokale .env
docker compose up -d --build
```

De meegeleverde `compose.yaml` gaat uit van een bestaand extern Docker-netwerk `glpi-network` en hostpoort 8096. Pas de netwerknaam zo nodig aan. `GLPI_URL` is het interne GLPI-adres (bijvoorbeeld `http://glpi`); `GLPI_PUBLIC_URL` is de URL waarop de browser GLPI kan bereiken (bijvoorbeeld `http://glpi-host:8095`). Het zijn verschillende adressen als GLPI via Docker-DNS wordt benaderd.

| Variabele | Betekenis |
|---|---|
| GLPI_URL | Interne GLPI basis-URL, zonder /api.php |
| GLPI_PUBLIC_URL | Browser-bereikbare GLPI basis-URL |
| APP_URL | Exacte publieke frontend origin; geen pad of afsluitende slash |
| GLPI_CLIENT_ID | OAuth client-ID |
| GLPI_CLIENT_SECRET | OAuth client-secret, uitsluitend server-side |
| GLPI_API_VERSION | 2.3 standaard. Alleen 2.x toegestaan. |
| GLPI_NETWORK | Extern Docker-netwerk |

### Toevoegen aan een bestaande GLPI-stack

Kopieer alleen de service `glpi-frontend` uit de meegeleverde compose en laat hem hetzelfde netwerk gebruiken als GLPI. Gebruik bij `build:` het absolute pad naar de gekloonde repository, of bouw een image:

```bash
docker build -t glpi-frontend:0.2.0 .
```

Vervang vervolgens `build: .` door `image: glpi-frontend:0.2.0`. Voeg de variabelen toe aan de stack-omgeving; hergebruik de netwerkdefinitie van de bestaande stack. Poort 8096 is vrij te wijzigen zolang APP_URL en de OAuth redirect URI overeenkomen. Geen GLPI-volumes aan de frontend koppelen.

## Beveiliging en beperkingen

Gebruik HTTPS achter een reverse proxy met een correcte APP_URL en GLPI_PUBLIC_URL in productie. Beperk toegang tot de dienst, gebruik individuele GLPI-accounts, least privilege en actuele GLPI-patches. Sessies en tokens staan uitsluitend in het werkgeheugen van de container en verdwijnen na een restart; gebruik één replica. Het uitloggen beëindigt de frontend-sessie, niet noodzakelijk de GLPI SSO-sessie. GLPI staat de acties toe of weigert ze; test vooral eigen tickets, interne notities, assets en entiteiten onder verschillende profielen voordat je productiegegevens toegankelijk maakt. De client gebruikt alleen geallowliste API-routes en geeft geen GLPI-tokens aan JavaScript door.

## Ontwikkeling en tests

Node.js 22+ (Docker gebruikt 24); geen dependencies installeren.

```bash
npm run check
npm test
npm start
```

De integratietest bootst tokenuitgifte, sessies, ticketlijst, hardware, ticketcreatie, taakcreatie, assetcreatie, moduletoegang, centrale/helpdeskrolscheiding en CSRF-wering na. Dit is geen test tegen een live GLPI-installatie. De API wordt uitsluitend via v2 aangeroepen.

## Roadmap

- M365 Equipment Mailboxes via Graph (beschikbaarheid, aanvragen, goedkeuring, annuleren). Microsoft Graph vereist een afzonderlijk appregistratie-/rechtenontwerp.
- Uitgebreide ticketfilters, zoekbare betrokkenen, bijlagen en volledige planning.
- Extra assetrelaties en velden, softwarepaginering, historische dashboardmetingen en server-side synchronisatie van widgetindelingen.
- Productiehardening, end-to-end tests tegen GLPI en CI/CD.

## Bronnen

- [GLPI 11.0.14 API controllers](https://github.com/glpi-project/glpi/tree/11.0.14/src/Glpi/Api/HL/Controller)
- [High-Level API](https://help.glpi-project.org/documentation/modules/configuration/general/api/restful-api-v2)
