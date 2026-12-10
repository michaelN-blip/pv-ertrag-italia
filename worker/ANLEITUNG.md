# PVGIS-Vermittler einrichten (Cloudflare Worker, kostenlos)

PVGIS erlaubt keine Abfragen direkt aus dem Browser. Damit die App trotzdem mit den
PVGIS-SARAH3-Stundenwerten rechnen kann, holt ein kleiner Cloudflare Worker die Daten bei
PVGIS ab und reicht sie an die App weiter. Der kostenlose Tarif von Cloudflare reicht dafür
(100.000 Abfragen pro Tag; eine Berechnung braucht zwei).

## Einrichten (ca. 10 Minuten, im Browser)

1. Auf <https://dash.cloudflare.com/sign-up> ein kostenloses Konto anlegen und die E-Mail bestätigen.
2. Im Cloudflare-Dashboard links **Workers & Pages** (je nach Ansicht unter **Compute**) öffnen.
3. **Erstellen** bzw. **Create** wählen, dann **Worker erstellen** (Vorlage „Hello World“).
4. Als Namen `pvgis-proxy` eingeben und auf **Bereitstellen** / **Deploy** tippen.
5. Danach **Code bearbeiten** / **Edit code** öffnen, den vorhandenen Code komplett löschen und
   den Inhalt der Datei [`pvgis-proxy.js`](pvgis-proxy.js) einfügen.
6. Oben rechts **Bereitstellen** / **Deploy** tippen.
7. Die Adresse des Workers kopieren. Sie sieht so aus:
   `https://pvgis-proxy.DEIN-NAME.workers.dev`

## Testen

Im Browser diese Adresse öffnen (Adresse des Workers einsetzen):

```
https://pvgis-proxy.DEIN-NAME.workers.dev/?type=horizon&lat=46.5&lon=11.35
```

Es muss ein Text erscheinen, der mit `{"inputs":{"location":` beginnt.

## In der App eintragen

In der App unter **Anlage → Verluste, Horizont & Wetterdaten**:

- **Wetterdaten:** „PVGIS-SARAH3 (Satellit, wie PVGIS)“
- **Adresse des PVGIS-Vermittlers:** die kopierte Adresse einfügen

Dann **Ertrag berechnen**. In der Statuszeile steht am Ende „(PVGIS-SARAH3)“, im Bericht unter
„Wetterdaten“ ebenfalls. Ist der Worker nicht erreichbar, rechnet die App automatisch mit ERA5
und der Satelliten-Korrektur weiter und schreibt das in die Statuszeile.

## Optional: nur die eigene App zulassen

Ohne weitere Einstellung kann jede Webseite den Worker benutzen. Wer das einschränken will:
im Worker unter **Einstellungen → Variablen und Geheimnisse** (**Settings → Variables**) eine
Variable `ALLOWED_ORIGIN` anlegen, Wert = Adresse der App ohne Pfad, z. B.
`https://michaeln-blip.github.io`, und erneut bereitstellen.

## Für Fortgeschrittene: über die Kommandozeile

```
cd worker
npx wrangler login
npx wrangler deploy
```

(`wrangler.toml` liegt im selben Ordner.)
