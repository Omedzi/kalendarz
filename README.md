# 💸 Prywatny Kalendarz Finansowy

Wspólny dziennik zarobków i strat dla małej grupy znajomych.
Każdy loguje się na swoje konto i **edytuje tylko swój kalendarz**. Kalendarze, bilanse i ranking pozostałych osób widzi w **trybie podglądu, tylko do odczytu**.

Strona działa na GitHub Pages. Logowanie i wspólne dane obsługuje darmowy **Firebase** od Google.

## Funkcje

- 🔐 Rejestracja, logowanie e-mailem i hasłem, przypomnienie hasła
- 👥 Grupa: każdy zarejestrowany użytkownik pojawia się na liście osób
- 👁 Podgląd cudzych kalendarzy. Edycja cudzych wpisów jest zablokowana na serwerze, nie tylko ukryta w wyglądzie
- 🗓️ Kalendarz miesięczny z kolorami zależnymi od kwoty
- ➕ Wpisy (zarobek albo strata, kwota, kategoria, opis), edycja, usuwanie z opcją „Cofnij”
- 📊 Bilans miesiąca (z porównaniem do poprzedniego), zarobki, straty i łączne saldo
- 📈 Wykres dziennego bilansu, statystyki, kategorie i ranking grupy
- 📷 Zdjęcia kuponów: do 6 zdjęć na dzień, powiększanie i pobieranie. Zdjęcia są automatycznie zmniejszane w przeglądarce (ok. 100–300 KB) i zapisywane w Firestore, więc działa to na darmowym planie
- ⚡ Zmiany widać u wszystkich na żywo, bez odświeżania strony
- 🌙 Ciemny motyw, wersja na telefon, skróty klawiszowe (`←` `→` `T` `N`)

---

## Konfiguracja (jednorazowo, ok. 10 minut)

### 1. Utwórz projekt Firebase
1. Wejdź na **https://console.firebase.google.com** i zaloguj się kontem Google.
2. Kliknij **Utwórz projekt** (Create project), wpisz nazwę, np. `kalendarz-finansowy`, i przejdź kreator. Google Analytics możesz wyłączyć.

### 2. Włącz logowanie
1. W menu po lewej wybierz **Build → Authentication → Get started**.
2. W zakładce **Sign-in method** wybierz **Email/Password**, włącz pierwszy przełącznik i zapisz.

### 3. Utwórz bazę danych
1. Wybierz **Build → Firestore Database → Create database**.
2. Lokalizacja: najlepiej europejska (np. `eur3` albo `europe-central2` w Warszawie).
3. Wybierz **Start in production mode**.
4. Po utworzeniu bazy wejdź w zakładkę **Rules** (Reguły), **usuń wszystko** i wklej zawartość pliku `firestore.rules` z tego repozytorium. Kliknij **Publish**.

> Te reguły sprawiają, że nikt nie może zmienić cudzych wpisów, nawet jeśli spróbuje obejść stronę.

### 4. Podłącz stronę do Firebase
1. Kliknij **⚙️ (Project settings)** obok „Project Overview”.
2. Na dole, w sekcji **Your apps**, kliknij ikonę **`</>`** (Web), wpisz dowolną nazwę i kliknij **Register app**.
3. Skopiuj pokazany obiekt `firebaseConfig` i wklej jego wartości do pliku **`firebase-config.js`**, w miejsce `WKLEJ_TUTAJ` i pozostałych przykładowych danych.

> Dane z `firebaseConfig` **nie są tajne**: Google projektuje je jako publiczne i można je bezpiecznie wrzucić na GitHuba. Ochronę zapewniają reguły z kroku 3.

### 5. Wrzuć na GitHuba i włącz GitHub Pages
1. Utwórz repozytorium i wgraj wszystkie pliki: `index.html`, `style.css`, `app.js`, `firebase-config.js`, `firestore.rules`, `README.md`.
2. Wejdź w **Settings → Pages**, w polu Source wybierz **Deploy from a branch**, gałąź `main`, folder `/ (root)`, i kliknij **Save**.
3. Po około minucie strona będzie pod adresem `https://TWOJ-LOGIN.github.io/NAZWA-REPO/`.
4. Wyślij link znajomym. Każdy klika **Rejestracja** i zakłada własne konto.

> Strony nie da się otworzyć dwuklikiem z dysku (`file://`), bo przeglądarka blokuje wtedy moduły JavaScript. Działa normalnie z GitHub Pages.

---

## 🔒 Jak zamknąć grupę dla obcych (zalecane)

Domyślnie konto może założyć każdy, kto zna link. Po rejestracji widziałby bilanse grupy, choć niczego by nie zmienił.
Żeby wpuścić tylko swoich, w Firestore → **Rules** zamień w funkcji `isMember()` linię:

```
return request.auth != null;
```

na listę Waszych e-maili:

```
return request.auth != null
    && request.auth.token.email in ['ja@gmail.com', 'kolega@gmail.com'];
```

i kliknij **Publish**. Osoba spoza listy może założyć konto, ale nie zobaczy żadnych danych.

## Struktura

```
index.html          – ekrany: logowanie, aplikacja, okna dialogowe
style.css           – wygląd (ciemny motyw, responsywność)
app.js              – logika: logowanie, synchronizacja, kalendarz, wykres, statystyki
firebase-config.js  – TU wklejasz konfigurację swojego projektu Firebase
firestore.rules     – reguły bezpieczeństwa do wklejenia w Firebase
```

## Aktualizacja reguł

Gdy w pliku `firestore.rules` pojawi się nowa wersja (np. po dodaniu zdjęć kuponów), wklej ją ponownie w **Firestore → Rules → Publish**. Wpisy i konta nie znikną, reguły decydują tylko o tym, kto co może.

## Koszty

Darmowy plan Firebase (Spark) z dużym zapasem wystarcza dla małej grupy. Nie trzeba podawać karty.
Baza na darmowym planie mieści 1 GB, czyli kilka tysięcy zdjęć kuponów.

Licencja: MIT
