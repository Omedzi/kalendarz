# 💸 Prywatny Kalendarz Finansowy

Dziennik zarobków i strat dla małej grupy znajomych, z kalendarzem, wykresem i statystykami.
Działa w całości w przeglądarce, bez serwera i bez logowania. Dane zostają na Twoim urządzeniu (localStorage).

## Funkcje

- 👥 **Grupa osób**: dodawanie, zmiana imienia i koloru, usuwanie. Każda osoba ma własne wpisy i saldo.
- 🗓️ **Kalendarz miesięczny**: dni na plusie są zielone, dni na minusie czerwone, a intensywność koloru zależy od kwoty.
- ➕ **Wpisy**: zarobek albo strata, kwota, kategoria i opis. Wpisy można edytować i usuwać, a usunięcie da się cofnąć.
- ⚡ **Szybkie kwoty** (+10, +50, +100, +500) oraz przechodzenie między dniami w oknie wpisu.
- 📊 **KPI**: bilans netto miesiąca (z porównaniem do poprzedniego), zarobki, straty i łączne saldo osoby.
- 📈 **Wykres dziennego bilansu** z podpowiedziami po najechaniu. Kliknięcie słupka otwiera dany dzień.
- 🧮 **Statystyki**: najlepszy i najgorszy dzień, średnia, największy zarobek i strata, kategorie, ostatnie wpisy.
- 🏆 **Ranking grupy** w danym miesiącu.
- 💾 **Kod danych / JSON**: kopiowanie, pobieranie pliku .json, import z pliku lub z pola tekstowego, czyszczenie danych.
- 🎨 **Motyw**: jasny, ciemny albo systemowy.
- 📱 **Wersja mobilna** i skróty klawiszowe: `←` `→` zmieniają miesiąc, `T` skacze do dziś, `N` dodaje nowy wpis.

## Uruchomienie

Wystarczy otworzyć `index.html` w przeglądarce.

## Publikacja na GitHub Pages

1. Utwórz nowe repozytorium na GitHubie (np. `kalendarz-finansowy`).
2. Wgraj pliki `index.html`, `style.css`, `app.js` i `README.md` (przycisk **Add file → Upload files**).
3. Wejdź w **Settings → Pages**.
4. W sekcji **Source** wybierz **Deploy from a branch**, gałąź `main` i folder `/ (root)`, a potem kliknij **Save**.
5. Po około minucie strona będzie dostępna pod adresem `https://TWOJ-LOGIN.github.io/kalendarz-finansowy/`.

## Ważne o danych

Wpisy zapisują się tylko w przeglądarce, w której je dodano. Każdy, kto otworzy stronę, ma własne, osobne dane.
Żeby przenieść dane na inne urządzenie, użyj przycisku **Kod danych / JSON**: skopiuj kod (albo pobierz plik) i zaimportuj go na drugim urządzeniu.

## Struktura

```
index.html   – układ strony i okna dialogowe
style.css    – wygląd (motyw jasny i ciemny, responsywność)
app.js       – logika: dane, kalendarz, wykres, statystyki, import/eksport
```

Licencja: MIT
