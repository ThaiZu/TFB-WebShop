# Tłumaczenia interfejsu webshopu

Źródłem są `fr.json`, `nl.json`, `pl.json`, `en.json` i `de.json`: płaskie obiekty `klucz: tekst`.
Przeniesiono po 414 kluczy z migracji `0086`–`0114` dotyczących i18n,
z zachowaniem INSERT IGNORE oraz aktualizacji z migracji 0088.
Nie odczytywano bazy: ewentualne późniejsze poprawki wykonane tylko w bazie
nie są zawarte w tych plikach.

Francuski jest ładowany jako fallback, niderlandzki, polski, angielski lub niemiecki przy jego wyborze lub
ustawieniu w profilu/butiku. Każdy język jest pobierany raz na otwarcie strony;
kolejne otwarcie/odświeżenie pobiera aktualny plik z `cache: no-store`.
JSON nie jest objęty obecną konfiguracją precache service workera.
Żaden z tych odczytów nie wywołuje API ani bazy danych.

W development edytuj pliki w `public/locales/` i odśwież stronę.
W produkcji podmień odpowiedni plik `locales/{język}.json` w katalogu
publikowanego sklepu. Nie wymaga to buildu ani restartu kontenera.
Zachowaj również zmiany w repozytorium, żeby następne wdrożenie ich nie nadpisało.
Jeżeli serwer/CDN wymusza własny cache, wyłącz go dla tej ścieżki lub wyczyść
przy podmianie plików. Wdrożenie samego nowego loadera wymaga jednorazowego buildu.

Zachowuj klucze i parametry, np. `{amount}`. Nowy język wymaga także zmiany
listy obsługiwanych języków i loadera w `webshop-i18n.jsx` oraz buildu.
Nie ma edytowalnego przez klienta ustawienia adresu źródła.

Obecny podział obejmuje cały interfejs sklepu, ponieważ wiele widoków to
modale na jednej stronie. Nie ma jeszcze ładowania słowników per widok.
Nazwy produktów i kategorii pozostają danymi API.

Sprawdź na telefonie i komputerze zmianę języka między FR, NL, PL, EN i DE
przy otwartym koszyku i na koncie. W panelu sieciowym powinny pojawić się
żądania `locales/*.json`. Wybór użytkownika ma pierwszeństwo przed językiem
początkowym sklepu. Lista języków katalogu nie ogranicza języków interfejsu.

Nazwy produktów, kategorii i zestawów oraz etykiety porcji są edytowane
w Adminie. Katalog otrzymuje `lang_code`, a wycena i zamówienie nagłówek
`Accept-Language`. W razie braku aliasu dla danego języka użytkownik
może zobaczyć nazwę bazową. Nie zmieniaj etykiet w historycznych zamówieniach.

Zatwierdzone lokalne dokumenty prawne są dostępne po francusku, niderlandzku
i polsku. Dla EN i DE sklep może skorzystać ze skonfigurowanych adresów API.
Jeśli ich brakuje, link prowadzi do francuskiego dokumentu. Dodawanie nowych
wersji dokumentów podlega osobnemu procesowi zatwierdzania.

Sprawdzenie spójności wykonują `npm run test:unit` oraz po kompilacji
`BUILD_DIR=dist node tests/ui-i18n.cjs`. Scenariusze działania przełącznika
i zmianę języka zestawu sprawdza też `tests/ui-product-menus.cjs`.
