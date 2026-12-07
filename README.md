# GLPI Frontend — ServiceDesk

Een zelfstandige, responsive webinterface voor GLPI 11. De frontend gebruikt uitsluitend de **High-Level REST API v2**. Geen legacy API, geen directe MariaDB-verbinding en geen wijzigingen aan GLPI-core. De backend voert verzoeken uit met het OAuth-token van de aangemelde GLPI-gebruiker.

## Versie 0.1

- Dashboard met live ticket- en computertellingen (afhankelijk van profielrechten).
- Ticketlijst met server-side paginering en statusfilter; zoeken binnen de afgebeelde pagina.
- Ticketdetail met tijdlijn, reacties, interne notities, oplossingen en statusupdates.
- Nieuwe incidenten en aanvragen.
- Assetlijst, custom assettypen en details; hardwarekaarten voor processor, RAM, SSD, GPU, batterij, voeding, firmware en netwerkkaarten; geïnstalleerde software.
- Kennisbank: artikelen raadplegen.
- Aanmelding via OAuth Authorization Code + PKCE, server-side tokenopslag, CSRF-bescherming en sessiecookie.
- Dockerfile zonder externe npm-dependencies.

**Pilot:** routes zijn gebaseerd op GLPI 11.0.14 (API 2.3). De integratietests gebruiken een gesimuleerde API; controleer de daadwerkelijke GLPI-versie en profielrechten in een testomgeving. Geen automatische SSO-configuratie, Graph-reserveringen, bijlagen, taak-/goedkeuringsbeheer of volledige GLPI-configuratie in deze versie. Assets zijn alleen-lezen. Een frontend mag geen vervanging zijn voor GLPI-rechten.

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
docker build -t glpi-frontend:0.1.0 .
```

Vervang vervolgens `build: .` door `image: glpi-frontend:0.1.0`. Voeg de variabelen toe aan de stack-omgeving; hergebruik de netwerkdefinitie van de bestaande stack. Poort 8096 is vrij te wijzigen zolang APP_URL en de OAuth redirect URI overeenkomen. Geen GLPI-volumes aan de frontend koppelen.

## Beveiliging en beperkingen

Gebruik HTTPS achter een reverse proxy met een correcte APP_URL en GLPI_PUBLIC_URL in productie. Beperk toegang tot de dienst, gebruik individuele GLPI-accounts, least privilege en actuele GLPI-patches. Sessies en tokens staan uitsluitend in het werkgeheugen van de container en verdwijnen na een restart; gebruik één replica. Het uitloggen beëindigt de frontend-sessie, niet noodzakelijk de GLPI SSO-sessie. GLPI staat de acties toe of weigert ze; test vooral eigen tickets, interne notities, assets en entiteiten onder verschillende profielen voordat je productiegegevens toegankelijk maakt. De client gebruikt alleen geallowliste API-routes en geeft geen GLPI-tokens aan JavaScript door.

## Ontwikkeling en tests

Node.js 22+ (Docker gebruikt 24); geen dependencies installeren.

```bash
npm run check
npm test
npm start
```

De test bootst tokenuitgifte, sessies, ticketlijst, hardware, ticketcreatie en CSRF-wering na. Dit is geen test tegen een live GLPI-installatie. De API wordt uitsluitend via v2 aangeroepen.

## Roadmap

- M365 Equipment Mailboxes via Graph (beschikbaarheid, aanvragen, goedkeuring, annuleren). Microsoft Graph vereist een afzonderlijk appregistratie-/rechtenontwerp.
- Ticketfilter op server / toewijzing / taken / goedkeuringen / bijlagen.
- Extra assetrelaties, softwarepaginering en dashboardgrafieken.
- Productiehardening, end-to-end tests tegen GLPI en CI/CD.

## Bronnen

- [GLPI 11.0.14 API controllers](https://github.com/glpi-project/glpi/tree/11.0.14/src/Glpi/Api/HL/Controller)
- [High-Level API](https://help.glpi-project.org/documentation/modules/configuration/general/api/restful-api-v2)
