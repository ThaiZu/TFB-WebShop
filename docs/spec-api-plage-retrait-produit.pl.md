# Zakres dat odbioru dla produktu

Specyfikacja dla centralnego API (`/api/v1`) i ERP. Napisana 20.12.2026.

## Potrzeba

Chcemy móc ustawić dla danego produktu, że data odbioru lub dostawy musi
mieścić się w określonym zakresie. Przykład: galette (ciasto Trzech Króli)
można zamówić już teraz, ale odebrać tylko między 2 a 15 stycznia.

Produkt pozostaje widoczny i można go zamówić. Ograniczone są tylko dni
odbioru. Zakres jest opcjonalny: produkt bez zakresu działa tak jak dziś.

To nie to samo co gama sezonowa (`availability_periods`). Gama decyduje, czy
produkt pojawia się w katalogu dla danej daty. Zakres odbioru decyduje, które
dni klient może wybrać, gdy produkt jest w koszyku. Oba mogą istnieć na tym
samym produkcie.

## Jak jest dzisiaj

Testy z 20.12.2026 na produkcyjnym API, sklep 4 (Halle).

Galette Frangipane (id 4100013) należy do gamy „Épiphanie”, od 01.11 do 15.01,
co roku.

- `GET /shops/4/products/available?date=2027-01-20`: galette nie ma na
  liście. Gama ją ukrywa, to jest poprawne.
- `GET /availability/days?shopId=4&mode=collect&from=2027-01-12&to=2027-01-19&productIds=4100013`:
  16, 17, 18 i 19.01 wracają jako `available: true`. Odpowiedź jest taka sama
  z `productIds` i bez. Nic więc nie ogranicza dni odbioru produktu.

## 1. Dane

Jedno ustawienie na produkt, na poziomie marki (tak jak gamy). Na razie bez
ustawień per sklep.

| Pole | Typ | Znaczenie |
|---|---|---|
| `is_recurring` | bool | `true`: zakres powtarza się co roku |
| `start_date`, `end_date` | date | stały zakres, gdy `is_recurring = false` |
| `from_md`, `to_md` | int MMDD | zakres roczny, gdy `is_recurring = true` (np. `102` i `115`) |
| `is_active` | bool | pozwala wyłączyć regułę bez jej usuwania |

Granice włącznie. Zakres roczny może przechodzić przez Nowy Rok (`from_md`
większe niż `to_md`, np. 1226 → 115), tak jak dziś przy gamach.

W ERP, na karcie produktu: blok „Zakres dat odbioru (opcjonalny)” z polami
„od”, „do” i polem wyboru „co roku”.

## 2. Katalog

Dotyczy: `GET /shops/{id}/products/available` oraz katalogu biurowego
`GET /webshop/offices/{officeId}/catalog`.

Każdy produkt zwraca pole `pickup_window`, `null` gdy nie ma zakresu.

```json
"pickup_window": {
  "from": "2027-01-02",
  "to": "2027-01-15",
  "is_recurring": true
}
```

`from` i `to` to konkretne daty wyliczone przez serwer: bieżący zakres albo
następny, jeśli bieżący już minął. Webshop nie musi liczyć powtórzeń.

Zakres nigdy nie filtruje katalogu. Produkt, którego zakres minął albo
dopiero nadejdzie, zostaje na liście (gama nadal filtruje tak jak dziś).

## 3. Dostępne dni

Endpoint: `GET /availability/days`. Webshop już wysyła `productIds=1,2,3`, z
produktami z koszyka i produktami zawartymi w menu.

Dzień staje się niedostępny, jeśli jest poza zakresem co najmniej jednego z
tych produktów:

```json
{
  "iso": "2026-12-30",
  "available": false,
  "reason": "product_window",
  "product_ids": [4100013]
}
```

`product_ids` mówi, które produkty blokują ten dzień. Webshop używa tego, żeby
napisać „Galette Frangipane: odbiór od 2 do 15 stycznia”.

Przy kilku ograniczonych produktach otwarte zostają tylko wspólne dni. Jeśli
zakresy się nie pokrywają, wszystkie dni są niedostępne, a webshop tłumaczy to
klientowi.

Gdy dzień ma kilka powodów, zwracamy najbardziej czytelny, w tej kolejności:
`closed`, `holiday`, `product_window`, `lead_time`, `cutoff`. Zamknięty sklep
pozostaje prawdziwym powodem, także dla ograniczonego produktu.

Reguła działa dla obu trybów (`collect` i `delivery`), również dla dostawy do
biura z `officeId` lub `siteId`.

Bez `productIds` odpowiedź się nie zmienia.

## 4. Sloty

Endpoint: `GET /availability/slots`. Jeśli przyszło `productIds`, a data jest
poza zakresem, wszystkie sloty wracają jako `available: false` z
`reason: "product_window"`. W przeciwnym razie nic się nie zmienia.

## 5. Zamówienie

Endpoint: `POST /webshop/orders`. Serwer odrzuca zamówienie, jeśli
`deliveryDate` jest poza zakresem któregoś produktu z koszyka, łącznie z
produktami w menu. Ukrycie po stronie webshopu nie wystarczy: koszyk zapisany
między wizytami albo bezpośrednie wywołanie API muszą zostać zablokowane tutaj.

Oczekiwana odpowiedź, HTTP 409:

```json
{
  "code": "WEBSHOP_PRODUCT_PICKUP_WINDOW",
  "error": "„Galette Frangipane” można odebrać od 02.01 do 15.01.",
  "product": "Galette Frangipane",
  "id_product": 4100013,
  "pickup_window": { "from": "2027-01-02", "to": "2027-01-15", "is_recurring": true }
}
```

Wycena (`POST /webshop/cart/quote`) nie odrzuca: data może się jeszcze
zmienić, gdy klient kompletuje koszyk. Decyduje zamówienie.

Porównujemy datę odbioru w strefie czasowej sklepu (Europe/Brussels), a nie
datę złożenia zamówienia.

## 6. Przypadki testowe

Galette z rocznym zakresem od 2 do 15 stycznia. Dziś: 20.12.2026.

| Wywołanie | Oczekiwany wynik |
|---|---|
| Katalog, `date=2026-12-22` | galette jest, `pickup_window` od 2027-01-02 do 2027-01-15 |
| Dni od 28.12 do 05.01, `productIds=4100013` | 28.12–01.01 jako `product_window`; od 02.01 otwarte (chyba że sklep zamknięty) |
| Te same dni bez `productIds` | jak dzisiaj |
| Galette + produkt ograniczony od 10.01 do 31.01 | otwarte tylko 10–15.01 |
| Galette + produkt ograniczony od 20.01 do 31.01 | żaden dzień nie jest otwarty |
| Zamówienie galette na 20.01.2027 | 409 `WEBSHOP_PRODUCT_PICKUP_WINDOW` |
| Zamówienie galette na 05.01.2027 | przyjęte |
| Zakres roczny 26.12 → 15.01, katalog czytany 20.01.2027 | `pickup_window` od 2027-12-26 do 2028-01-15 |
| Produkt bez zakresu | nigdzie żadnych zmian |

## 7. Po stronie webshopu

Co zrobimy w tym repozytorium, gdy API będzie gotowe:

- pokazać zakres na karcie i w szczegółach produktu („Odbiór od 2 do 15 stycznia”);
- wyszarzyć dni `product_window` w kalendarzu, z nazwą produktu;
- gdy klient dodaje produkt, a wybrana data jest poza zakresem, zaproponować pierwszą możliwą datę;
- przetłumaczyć kod `WEBSHOP_PRODUCT_PICKUP_WINDOW` na 4 języki.

## Otwarte pytania

- Czy kiedyś będzie potrzebny inny zakres w zależności od sklepu?
- Jeśli galette zostaje w gamie „Épiphanie” (01.11–15.01), jest widoczna do
  15.01 i odbierana od 2 do 15.01. Jeśli ma być widoczna przez cały rok, trzeba
  ją z tej gamy usunąć. Do potwierdzenia z marką.
