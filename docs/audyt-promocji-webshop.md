# Audyt naliczania promocji w WebShopie

Audyt obejmuje ścieżkę od karty produktu do przekazania kwoty do płatności oraz oddzielny, starszy adapter ERP. Punktem wyjścia był [WebShop 741618f](https://github.com/ThaiZu/TFB-WebShop/commit/741618f3b83269d099a8cbdf31e5dd9ba529ece0) na `main-pending`. Testy serwisów korzystały z kopii [TFB-Api b1c3565](https://github.com/ThaiZu/TFB-Api/tree/b1c3565cf0d0148e0a0e9aa99ad5b7d559c6f464) z `master-pending`. Poprawki i testy regresji znajdują się w rewizji WebShopu dodającej ten raport.

## Metoda i zakres dowodów

W każdej z trzech rund pracowało trzech nowych testerów bez historii rozmowy i bez dostępu w ramach zlecenia do kodu implementacji. Otrzymali zachowanie do zbadania, publiczne przykłady danych i interfejs uruchamiania. Sprawdzali osobno kartę i koszyk, zakup oraz reguły ERP. Koordynator porównał obserwacje z kodem, odtworzył usterki, poprawił je i powtórzył sprawdzenia.

- W Chromium działał zbudowany WebShop. Playwright podstawiał odpowiedzi HTTP i liczył wywołania zamówień oraz płatności. Przypadki z niespójną odpowiedzią HTTP 200 celowo sprawdzały odporność klienta. Prawidłowo działający serwer odrzuca brak wymaganej grupy.
- W PHPUnit wykonano rzeczywiste klasy wyceny z kontrolowanymi danymi i zależnościami. Wymagań dotyczących uprawnień centrali ani Panelu nie zmieniano.
- W testach starszego adaptera PHP podstawiono listy i szczegóły reguł ERP oraz kontrolowany czas sklepu. Wdrożenie Vite korzysta z [centralnej wyceny](../API-CONNECTION.md). Wyniki tych dwóch ścieżek należy rozpatrywać osobno.
- Brak udziału produkcji, prawdziwych klientów i zewnętrznych płatności. Testy nie potwierdzają konfiguracji sklepów, trwałego zapisu zamówienia we wspólnej bazie, działania webhooków Stripe ani rozliczeń bankowych.

## Wyniki kolejnych rund

| Runda | Co wykryto i sprawdzono | Poprawka oraz wynik powtórzenia |
| --- | --- | --- |
| 1 · karta | Przy pustym koszyku 5 sztuk po 6,90 € utrzymywało cenę 27,60 € po końcu oferty 4+1. Kolejna karta mogła powtórzyć oszczędność już obecną w koszyku. | Podgląd ma własny termin odświeżenia wyznaczony przez serwer. Po wygaśnięciu jest 34,50 €. Karta pokazuje dodatkową oszczędność. Wcześniejszy komplet nie daje drugiej obniżki. |
| 1 · zakup | Po odrzuceniu oferty w zamówieniu dało się ponawiać ten sam błędny zakup. W syntetycznej wycenie z utratą jednego z dwóch rabatów klient mógł zaakceptować 24 € zamiast 21 €. | Brak potwierdzenia wybranej promocji przerywa finalizację. Odrzucenie grupy przywraca edytowalny koszyk. Pole na kod znika przy wybranym zestawie. Wcześniej wprowadzony kod można usunąć. |
| 1 · ERP | Niespełniony próg lub liczba sztuk w pierwszej ofercie blokowały kolejną. Ilości ułamkowe mogły wygenerować gratis, a ujemna cena ujemny rabat. | Wybór pierwszej spełnionej reguły, zliczanie całych ilości, ograniczenie kwoty do wartości koszyka. Przy ponowieniu 472 porównań kwot z 615 prób nie było rozbieżności. Pozostałe 143 próby były obserwacyjne. W dwóch oczekiwaniach skorygowano koniec czasu zgodnie z kontraktem API. |
| 2 · karta i koszyk | Po przerwaniu sieci można było ponowić wycenę. Po HTTP 503 z kodem SERVICE_UNAVAILABLE brakowało przycisku. | Kody HTTP 408, 429 i 5xx pozwalają ponowić żądanie również przy odpowiedzi z kodem biznesowym. Brak ceny blokuje przejście z koszyka do zakupu. Po odzyskaniu połączenia ilości pozostały bez zmian. |
| 2 · zakup | Sześć prób na 1440 i 390 px obejmowało dwa odrzucenia 422 i utratę rabatu w wycenie. | Po usunięciu niedostępnego zestawu w każdej próbie do symulowanej płatności trafiło raz 9 €. Dodano wskazanie wiersza, gdy da się ustalić brakującą ofertę. |
| 2 · ERP | W trzech z 75 prób pierwsze oczekiwanie zakładało obcięcie ilości 3,001, 4,9 i 5,999 w dół. | Weryfikacja z metodą `PromotionCalculationService::discreteUnitCount` potwierdziła pominięcie całego ułamkowego wiersza w wyliczeniu sztuk. Po uwzględnieniu tej zasady 75/75 zgodnych. |
| 3 · karta i koszyk | Przy offline i 503 karta przedstawiała nadal 4+1 obok 41,40 € za sześć sztuk. | Karta ukrywa wskaźnik promocji, informuje o braku potwierdzenia i pozwala ponowić wycenę. Po ponowieniu jest 34,50 €. Powtórzono osiem prób karty i koszyka, w tym wygaśnięcie z awarią. |
| 3 · zakup | Sprawdzono pominięcie drugiego rabatu oraz oba warianty 422. | Powtórka 3/3. Przy błędnej wycenie zero zamówień, przy odrzuconych zamówieniach zero płatności. Po poprawie jedno wywołanie płatności na 9 € w każdej próbie. Sprawdzane są też klucze wierszy w `promotion_selections`, jeśli API zwraca grupy. |
| 3 · ERP | Po poprawie błędu składni w dodanym punkcie podstawiania danych 111/111 kontroli kwoty i reguły przeszło. Dodatkowo wykonano siedem sond. | Próg dotyczy całej wartości paragonu. Samo pomijanie ułamków przy liczeniu gratisów nie usuwa ich z przekazanej kwoty paragonu. Starsza ścieżka zamówienia ERP odrzuca niecałkowite ilości przed rzutowaniem. Zakup porcji jako osobnej sztuki nadal jest możliwy. |

## Kontrola po ostatnich poprawkach

| Zakres | Wynik |
| --- | --- |
| JavaScript | 337/337 testów, bez pominiętych |
| Chromium | 13/13 zestawów po powtórzeniu. W ostatnim scenariuszu baner zgód zasłaniał przycisk na telefonie. Test obsługuje baner również wtedy, gdy pojawi się później. |
| Wyliczenia koszyka | 1639 asercji, w tym 400 syntetycznych koszyków |
| TFB-Api | 378 testów i 1929 asercji, w tym lokalny test z 13 wariantami |
| Starszy adapter | 43 kontrole ERP, reguła lokalna i 46 kontroli kumulacji. Powtórzenie 75 i 118 prób z rund 2 i 3 dało te same kwoty oraz etykiety reguł. |
| Ponowne odtworzenie zgłoszeń | Osiem prób karty i koszyka oraz trzy próby finalizacji z błędem promocji, wszystkie zgodne po poprawkach |

Liczby dotyczą różnych poziomów testów i częściowo pokrywających się przypadków. Nie należy ich sumować jako liczby unikalnych scenariuszy.

## Jak odtworzyć regresję

Wymagane są zależności projektu, Playwright z Chromium oraz PHP. Dla każdej próby używaj nowej sesji i danych testowych. Z katalogu WebShopu w Bash uruchom poniższe polecenia.

```bash
node --test tests/*.test.mjs
node php-api/tests/totaux_test.cjs
php php-api/tests/erp_promos_test.php
php php-api/tests/promo_cumulative_test.php

build=$(mktemp -d)
SITE_BASE=/ VITE_API_BASE_URL=https://api.example.invalid/api/v1 npm run build -- --outDir "$build"
export FIDELITY_BUILD="$build" WS_PROMOTION_BUILD="$build"
for suite in promotion-gauge promotion-gauge-portions multiple-promotion-groups voucher-promotion basket voucher-activation voucher-awards loyalty-checkout
do
  node "tests/ui-$suite.cjs" || exit 1
done
```

Dla pięciu pozostałych scenariuszy przygotuj lokalne HTTPS pod `https://webshop.tfbuddy.local/` z osobnym buildem Vite, `SITE_BASE=/` i `VITE_API_BASE_URL=https://webshop.tfbuddy.local/api/v1`. Podczas audytu ruch do plików statycznych przechwytywał Playwright i odczytywał je z tego buildu. Zewnętrzny ruch był blokowany. Uruchom kolejno `node tests/ui-NAZWA.cjs` dla `cart-promotion-rewards`, `fractional-promotion`, `promotion-preview-stability`, `promotion-receipt-threshold` i `upcoming-promotions`.

W oddzielnej, izolowanej kopii API z zależnościami wykonaj `php vendor/bin/phpunit --do-not-cache-result tests/Unit/Webshop tests/Unit/Sales/*Promotion*Test.php tests/Unit/Sales/PosCartQuote*Test.php`. W audycie do 377 testów repozytorium dodano lokalnie test z 13 wariantami 2+1. Poniżej są oczekiwane kwoty dla ceny 5 € i nagrody natychmiastowej z tej samej puli, bez dostawy i innych zniżek.

| Sztuki | Ustawienie | Rabat | Do zapłaty |
| --- | --- | --- | --- |
| 2 / 3 / 4 / 6 | Powtarzalna, oba kanały | 0 / 5 / 5 / 10 € | 10 / 10 / 15 / 20 € |
| 3 | Tylko kod bez podania kodu, tylko POS, próg 100 €, próg 15,01 € albo po terminie | 0 € | 15 € |
| 3 | Próg 15 € albo kanał WEB_SHOP | 5 € | 10 € |
| 6 | Jednorazowa | 5 € | 25 € |
| 9 | Limit dwóch zastosowań | 10 € | 35 € |

## Kontrola przed wdrożeniem

1. Na TEST skonfiguruj aktywną promocję 2+1 i powtórz powyższe przypadki. Porównaj `totals`, pozycje, `webshop_order.quote_snapshot` oraz kwotę sesji Stripe w trybie testowym.
2. Wyłącz jedną z dwóch wybranych promocji tuż przed zakupem. Sprawdź brak obciążenia i możliwość poprawienia koszyka. API zwracające tylko kod 422 bez identyfikatora grupy pozwala pokazać jedynie ogólną informację. Do jednoznacznego wskazania pozycji potrzebny jest identyfikator w błędzie.
3. Zasymuluj utratę odpowiedzi po wysłaniu zamówienia. Sprawdź ponowienie z tym samym kluczem i wyklucz drugie zamówienie. Brak odpowiedzi nie potwierdza odrzucenia.
4. Starszy adapter rozpatruje pierwszą stronę do 100 ofert i może pobierać osobne szczegóły kilku reguł. Podgląd bez pozycji zna tylko priorytet, a zamówienie sprawdza faktyczny koszyk. Jeśli ten adapter jest nadal wdrożony, zmierz opóźnienie przy dużej liczbie reguł.
