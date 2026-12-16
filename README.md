# MŚ PDC 2027: drabinka jako tarcza

Strona: https://gabrieldrozd.github.io/ms-darts-2027/

Drabinka mistrzostw świata PDC 2027 narysowana jako tarcza do darta: 128 graczy na brzegu, mistrz w środku. Kliknij gracza, żeby zobaczyć jego drogę i szanse na każdą rundę; tryb „co jeśli” przelicza drabinkę po wymyślonych wynikach.

## Jak to działa

- `scripts/wiki.py` czyta stronę Wikipedii o MŚ: drabinkę, terminarz, sety, średnie i kraje graczy.
- `scripts/model.py` liczy formę graczy ze średnich meczów z 2026 (Players Championship Finals, Grand Slam, UK Open, World Grand Prix, MŚ 2026) i dopasowuje model do wyników MŚ 2026 i 2027 (`data/model.json`).
- `scripts/build.py` składa `docs/data.json`: wyniki, terminarz, formę i historię szans na tytuł.
- GitHub Actions uruchamia `build.py` co 10 minut i publikuje `docs/` na GitHub Pages, gdy dane się zmienią.
- Strona (`docs/index.html`) liczy szanse w przeglądarce tym samym modelem, więc tryb „co jeśli” działa od razu.

## Model

Szansa na lega rośnie z różnicą form (logistycznie, współczynnik `k`). Z lega liczymy seta (do 3 legów), z seta mecz w formacie rundy (do 3, 4, 5, 6 albo 7 setów), a potem szanse dojścia do każdej rundy po całej drabince. Forma to średnia z meczów ściągnięta do wartości `prior` z wagą `m`, więc gracz z jednym meczem nie dostaje skrajnej oceny.

Uproszczenia: bez przewagi rzutu i bez reguły dwóch legów przewagi w secie decydującym.

## Dane

Wikipedia, „2027 PDC World Darts Championship” i strony turniejów PDC 2026, licencja CC BY-SA 4.0.

Lokalnie:

```bash
python3 scripts/model.py     # forma i dopasowanie modelu (raz)
python3 scripts/build.py     # docs/data.json z aktualnej Wikipedii
```
