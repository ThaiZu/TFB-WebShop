# Połączenie webshopu z centralnym API

Webshop wywołuje bezpośrednio istniejącą aplikację `api`, wspólną dla admin,
panel i pozostałych aplikacji. Adres ustawia osoba wdrażająca aplikację przez
`VITE_API_BASE_URL`. Nie jest to ustawienie dostępne w interfejsie sklepu.

## Obowiązujący schemat i wycena

Podstawą jest [schemat TFB-Api z eksportu test_db z 30.12.2026](https://github.com/ThaiZu/TFB-Api/tree/master-pending/database/reference) wraz z późniejszymi migracjami. Definicje z `backend/schema/ws_schema.sql` dotyczą poprzedniej architektury. W aktualnym schemacie nie ma tabel `ws_param` i `ws_pricing_rules`.

| Etap | Gdzie sprawdzić |
| --- | --- |
| Połączenie | `src/main.jsx` ładuje adaptery i `api-config.js`. Wdrożenia Vite na TEST i produkcję kierują przeglądarkę do `/api/v1`. |
| Wycena | `webshop-quote-api.jsx` wysyła koszyk do `POST /webshop/cart/quote`. W TFB-Api standardowy koszyk obsługują `WebshopCartQuoteService`, `PosCartQuoteService::quoteForWebshop` i `PromotionCalculationService`. |
| Złożenie zamówienia | `webshop-orders-api.jsx` używa `POST /webshop/orders`. API ponownie wycenia koszyk i utrwala wynik w `webshop_order.quote_snapshot`. |
| Stripe | `WebshopCheckoutService` oblicza wartość w centach z zapisanej kwoty `totals.gross_after_discount`. |

Ustalając powód rabatu dla konkretnego zamówienia, skorzystaj z [zapytań diagnostycznych TFB-Api](https://github.com/ThaiZu/TFB-Api/blob/master-pending/database/reference/webshop-promotion-checks.sql). Sprawdź również `ws_shop_weekday_discount`, który dotyczy dnia realizacji. Historyczny parametr `promos_source` i funkcja `cross_portion_rule()` należą do osobnego adaptera PHP.

### Jak sprawdzić promocję w koszyku

[Raport z trzech rund audytu i procedura testów](docs/audyt-promocji-webshop.md)

1. W żądaniu `/webshop/cart/quote` sprawdź sklep, datę, pozycje, porcje i ilości. Pole `promotion_preview_line_key` oznacza podgląd. Sugestia może pokazywać kwotę brakującą do progu. Przyznany rabat sprawdzaj w `applied_promotions`, pozycjach oraz `totals`.
2. Po zmianie składu na karcie produktu poczekaj na wycenę dla nowego wyboru. Wskaźnik liczby sztuk może reagować od razu. Kwota oszczędności i liczba gratisów wymagają aktualnej odpowiedzi. Przy zmianie okna promocji koszyk i otwarta karta produktu korzystają z `next_recalculation_at` oraz `server_time`.
3. Dla oferty automatycznej 2+1 na te same produkty po 5 € sprawdź kolejno 2, 3 i 4 sztuki. Bez innych obniżek oczekuj 10 €, 10 € i 15 €. Przy 3 sztukach w kanale tylko POS, bez wymaganego kodu lub z progiem 100 € oczekuj 15 €. Porównaj `gross_after_discount` z ceną w koszyku, uwzględniając osobne koszty dostawy przy zamawianiu.
4. Regresje obejmują [podgląd i gratisy](tests/ui-promotion-gauge.cjs), [próg paragonu](tests/ui-promotion-receipt-threshold.cjs) oraz [kilka ofert w zamówieniu](tests/ui-multiple-promotion-groups.cjs). Testy przeglądarkowe używają kontrolowanych odpowiedzi API.

Starszy adapter PHP obsługuje jedną regułę ERP według priorytetu. Wymaga natychmiastowego gratisu z tej samej puli, rozliczanego w całych sztukach. Pomija niewspierane konfiguracje, w tym odrębne pule nagród oraz cele wymagające konkretnej porcji. Jego [test](php-api/tests/erp_promos_test.php) uruchamiaj osobno.

## Development

Lokalny compose `/home/szymon/projects/compose/docker-compose.webshop.yml`
uruchamia Vite z ustawieniami:

```sh
SITE_BASE=/ VITE_API_BASE_URL=https://tfb.tfbuddy.local/api/v1 npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Frontend jest dostępny pod `https://webshop.tfbuddy.local`.
Zmiany kodu obsługuje Vite; zmiana zmiennej w compose wymaga odtworzenia
kontenera Vite. Routing API spod domeny webshopu został usunięty.
Kontener legacy PHP nie jest wystawiony przez Traefik.

## Build produkcyjny

Po zainstalowaniu zależności przez `npm ci`:

```sh
SITE_BASE=/ VITE_API_BASE_URL=https://atelierby.tfbuddy.com/api/v1 npm run build
```

Należy opublikować cały katalog `dist`, w tym `api-runtime-config.js`,
na serwerze statycznym dla `https://webshop.atelierby.be`.
Strony zaproszenia i resetowania hasła korzystają z tego wygenerowanego pliku;
aplikacja React otrzymuje ten sam adres podczas kompilacji.
Zmiana adresu API wymaga nowego buildu. Również automatyzacja wdrożenia musi
przekazać tę zmienną; brak lub nieprawidłowy adres zatrzyma start/build.

Adres jest publiczny i nie może zawierać sekretów. Musi być pełnym adresem
HTTP(S) zakończonym `/api/v1`, bez danych logowania, parametrów i fragmentu.

### GitHub Pages (opcjonalnie)

Workflow Pages uruchamia build, gdy GitHub Pages jest włączone dla repozytorium.
Dla Pages ustaw publiczny adres API w zmiennej repozytorium `VITE_API_BASE_URL`
w **Settings → Secrets and variables → Actions → Variables**. Adres musi
obejmować `/api/v1`. Workflows `Deploy Webshop TEST` i `Deploy Webshop PRODUCTION`
mają własne adresy API.

### Reverse proxy wymagany w produkcji

`webshop.atelierby.be/api/v1/*` musi być przekazywane przez Traefik do usługi
API. Bez tego przeglądarka łączy się bezpośrednio z drugim hostem API, a nowe
wersje Chromium mogą wyświetlić prośbę o dostęp do lokalnych aplikacji i usług.

Gotowy fragment etykiet znajduje się w
[`deploy/traefik-same-origin-api.yml`](deploy/traefik-same-origin-api.yml).
Dodaj go do usługi webshopu i zachowaj wyższy priorytet routera API niż routera
obsługującego całą domenę webshopu. Usługa `tfb@docker` jest istniejącą usługą
API w bieżącej konfiguracji Traefik; jeżeli na produkcji ma inną nazwę, podmień
wyłącznie jej nazwę w ostatniej etykiecie.

**Dopiero po potwierdzeniu, że `https://webshop.atelierby.be/api/v1/shops`
zwraca `200`, zbuduj frontend z poniższą dodatkową zmienną:**

```sh
SITE_BASE=/ VITE_API_BASE_URL=https://atelierby.tfbuddy.com/api/v1 \
  VITE_SAME_ORIGIN_API=1 npm run build
```

`VITE_API_BASE_URL` pozostaje rzeczywistym adresem API dla proxy Vite i walidacji
konfiguracji. `VITE_SAME_ORIGIN_API=1` zmienia wyłącznie adres używany przez
przeglądarkę na `/api/v1`.

## CORS i zakres zmian

API musi zezwalać na origin frontendu. Istniejące reguły dopuszczają lokalną
domenę; w kodzie API dodano dokładny origin `https://webshop.atelierby.be`.
Zmiany kodu API trzeba wdrożyć razem z uruchomieniem sklepu na produkcji.
Nie wykonywano wdrożenia ani zapytań do produkcyjnego API.

Ta konfiguracja wybiera serwer API. Nie dostosowuje jeszcze kontraktów
endpointów odziedziczonych po `WebShop/php-api`. Obsługa katalogu, logowania,
koszyka i zamówień wymaga osobnej weryfikacji i migracji do centralnego API;
odpowiedzi 404 dla brakujących endpointów nie oznaczają błędu konfiguracji URL.
Nie jest potrzebna lokalna konfiguracja bazy danych dla webshopu.

## Domeny produkcyjne .be

Adres główny: `https://webshop.atelierby.be`.
Alias: `https://www.webshop.atelierby.be` — przekierowanie 301/308 na adres główny
z zachowaniem ścieżki i query string (ważne dla zaproszeń i powrotów Stripe).
Oba hosty wymagają DNS i certyfikatu TLS; certyfikat dla `*.atelierby.be` sam
nie obejmuje zagnieżdżonej nazwy `www.webshop.atelierby.be`.
API dopuszcza oba dokładne originy HTTPS. Ustawienia URL sklepu dla zaproszeń
i powrotów płatności powinny wskazywać adres główny bez `www`.
Adres API i parametr buildu `SITE_BASE=/` pozostają bez zmian.

## Trwałe logowanie WebShopu (60 dni)

Nowy frontend wymaga cookie `__Secure-ws_refresh` (HttpOnly, Secure, SameSite=Lax).
Dlatego przed jego wdrożeniem musi działać opisany wyżej reverse proxy `/api/v1`
i build z `VITE_SAME_ORIGIN_API=1`. Nie używać starego bezpośredniego połączenia
`.atelierby.be` → `.tfbuddy.com` do logowania przez cookie. Backend odrzuca
cross-site żądania tego transportu. Nie należy obchodzić tego przez wildcard CORS
ani przechowywanie długiego tokenu w JavaScript.

Najpierw sprawdzić proxy i HTTPS, następnie wdrożyć API oraz cały nowy build
WebShopu. Test: zalogować się, zamknąć kartę, ponownie otworzyć stronę główną —
powinny wrócić konto i sklep. Po wylogowaniu ponowne otwarcie ma pozostać
niezalogowane. Pozostali klienci API zachowują dotychczasowy kontrakt tokenów.
Szczegóły i ograniczenia testów: `docs/browser-storage.md`.

## Powrót gościa z płatności Stripe

W tej samej karcie można mieć kilka oczekujących zamówień. Wpis `ws.pendingPay` w sessionStorage zawiera ostatni `orderRef` oraz tablicę starszych referencji `previous`. Starszy wpis z samym `orderRef` nadal działa. Każde wznowienie wymaga tokena tego zamówienia. Wylogowanie usuwa całą listę i tokeny.

Przycisk wznowienia otwiera sprawdzenie statusu. Wyłącznie osobne działanie klienta może ponowić checkout. Odpowiedź `failed` z POST `/webshop/orders/{ref}/stripe-status` wymaga zgodnej referencji, dodatniej kwoty w centach i waluty EUR. Statusy `processing` i `pending` oraz brak jednoznacznej odpowiedzi blokują ponowienie. Po HTTP 409 sprawdzamy anulowanie przez autoryzowany GET zamówienia. Potwierdzone anulowanie i rozliczenie usuwają z listy tylko tę referencję.

Testy `tests/ui-guest-payment-recovery.cjs` i `tests/ui-guest-confirmation.cjs` używają lokalnego buildu wskazanego przez FIDELITY_BUILD, przygotowanego z SITE_BASE=/ i VITE_API_BASE_URL=https://api.example.invalid/api/v1. Odpowiedzi operatora i API są symulowane.

Przy wznowieniu płatności gościa kwota w centach musi zgadzać się z polem `total` zamówienia. Dla `not_started` dopuszczalny jest brak kwoty próby. Niezgodność waluty, metody płatności lub informacji o opłaceniu blokuje ponowienie i formularz e-mail do czasu odświeżenia spójnych danych.

W nowych zamówieniach wraz z pozycjami w tej samej karcie zapisywana jest suma przyjęta przez API podczas zakupu. Jest ona dodatkowo porównywana z sumą zwracaną po powrocie z płatności. Starsze wpisy bez sumy zachowują kontrolę zgodności odpowiedzi API.
