# Instrukcje dla agentów TFB-WebShop

## Publikacja zmian

- Pracuj na `main-pending`. Przed edycją pobierz aktualny stan zdalny i sprawdź status. Jeśli gałąź robocza nie istnieje, utwórz ją z `origin/main`. Zachowaj istniejące zmiany i historię.
- Po zakończeniu zadania przetestuj zmiany, wykonaj commit i push wyłącznie na `main-pending`. Otwórz lub zaktualizuj PR do `main` do ręcznego przeglądu przez właściciela.
- Nie wykonuj commitów ani pushy na `main` lub `master`. Nie scalaj PR, nie włączaj automatycznego scalania i nie uruchamiaj wdrożenia. Decyzja o scaleniu i samo scalenie należą do właściciela.
- Zachowaj gałąź `main-pending` także po ręcznym scaleniu. Nie usuwaj jej i nie nadpisuj jej historii przez force push.

## Schemat i wycena

- Obowiązuje [schemat referencyjny TFB-Api](https://github.com/ThaiZu/TFB-Api/tree/master-pending/database/reference) z eksportu `test_db` z 30.12.2026 wraz z późniejszymi migracjami. Lokalnie szukaj go w `../TFB-Api/database/reference/`.
- Wyceny i płatności sprawdzaj według [połączenia z centralnym API](API-CONNECTION.md). `php-api/` i `backend/schema/ws_schema.sql` opisują starszą integrację. Dla wdrożeń Vite na TEST i produkcji ustalaj rzeczywistą trasę od `src/main.jsx` i `api-config.js` do kontrolera TFB-Api.
