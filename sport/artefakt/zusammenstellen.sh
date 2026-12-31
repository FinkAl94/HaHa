#!/usr/bin/env bash
# Stellt den Inhalt der privaten Claude-Seite zusammen: bash artefakt/zusammenstellen.sh <Zielordner>
# ACHTUNG: Das Ziel enthält den Signaturschlüssel und gehört nicht in dieses öffentliche Repository.
set -euo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"; Z="${1:?Zielordner fehlt}"
mkdir -p "$Z"; Z="$(cd "$Z" && pwd)"
case "$Z/" in "$R"/*) echo "Zielordner muss außerhalb des Repositorys liegen" >&2; exit 1;; esac
cp "$R/artefakt/index.html" "$R/artefakt/beispiele.json" "$R/dist/Spielesammlung.html" "$Z/"
cd "$R"
for f in README.md build.js package.json package-lock.json .gitignore src/* artefakt/* $(find android -type f); do
  case "$f" in
    .gitignore) n=gitignore.txt;;
    *.json|*.md|*.png|*.svg) n="$f";;
    *) n="$f.txt";;
  esac
  mkdir -p "$Z/quelle/$(dirname "$n")"; cp "$f" "$Z/quelle/$n"
done
base64 -w 76 build/app.keystore > "$Z/quelle/android/schluessel.keystore.base64.txt"
