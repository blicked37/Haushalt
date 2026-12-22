# Haushalt – gemeinsame Einkaufsliste und Vorrat

Installierbare Web-App (PWA) für zwei Personen: Einkaufsliste, Kühlschrank/Tiefkühler/Vorrat, Grundvorrat, feste Infos je Artikel (Laden, Notiz). Abgleich in Echtzeit über Firebase (Cloud Firestore, anonyme Anmeldung), offline zuerst.

**App:** https://blicked37.github.io/Haushalt/

Dieses Repo ist öffentlich: Hier stehen keine echten Vorräte, Namen oder Haushaltscodes. Die Firebase-Web-Konfiguration in `config.js` darf öffentlich sein, den Schutz leisten die Regeln unten.

## Firestore-Regeln

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /haushalte/{h} {
      function ich() { return request.auth.uid; }
      function dabei() {
        return request.auth != null
          && ich() in get(/databases/$(database)/documents/haushalte/$(h)).data.mitglieder;
      }
      allow get: if request.auth != null && resource != null && ich() in resource.data.mitglieder;
      allow list, delete: if false;
      // Anlegen: nur mit langem Code und nur mit sich selbst als Mitglied
      allow create: if request.auth != null && h.size() >= 20
        && request.resource.data.keys().hasOnly(['mitglieder', 'angelegt'])
        && request.resource.data.mitglieder == [ich()];
      // Beitreten: wer den Code kennt, darf nur sich selbst ergaenzen
      allow update: if request.auth != null
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['mitglieder'])
        && request.resource.data.mitglieder.size() <= 10
        && request.resource.data.mitglieder.toSet()
           == resource.data.mitglieder.toSet().union([ich()].toSet());
      match /einkauf/{id} { allow read, write: if dabei(); }
      match /vorrat/{id}  { allow read, write: if dabei(); }
      match /artikel/{id} { allow read, write: if dabei(); }
    }
  }
}
```

## Daten

`haushalte/{code}`: `mitglieder` (uids), `angelegt`. Darunter:
- `einkauf/{id}`: name, menge, kategorie, erledigt, geaendert
- `vorrat/{id}`: name, menge, kategorie, ort (Kühlschrank/Tiefkühler/Vorrat), immerDa, haltbarBis, geaendert
- `artikel/{id}`: name, laden, notiz – feste Infos je Artikel, bleiben auch, wenn der Artikel gerade nirgends steht

Dokument-ID = Name klein, ä→ae, ß→ss, Rest zu `-`.

## Technik

Firebase JS SDK 13.5.1 liegt unter `vendor/firebase/` (Import auf `./firebase-app.js` umgestellt). Service Worker: zuerst Cache, im Hintergrund aktualisieren; Cache-Namen `ek-…`, nur eigene Caches löschen (alle Apps unter blicked37.github.io teilen sich den Speicher).
