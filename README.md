# Nauca

Adaptive flashcard learning web app inspired by Quizlet's **Learn** mode, built with React, TypeScript, and Vite.

## Features

- **Adaptive Learn Mode**: Round-based sessions (configurable 5/7/10/15 cards), progressive task difficulty (Choice -> Written -> Classic Flashcard, reorderable or randomized), mistake re-queuing, and cross-session spaced repetition (SM-2).
- **Sub-Modes**: Learn, Write, Spell (Web Speech API), Cross-Session Review, and Match Mini-Game.
- **Multi-Meaning & Hint Support**: Parenthetical hints `(...)` ignored in strict grading, configurable `;`/`,` multiplicity handling, and Strict / Moderate / Loose answer validation with optional re-type enforcement.
- **Profiles & Encryption**: Multiple local user profiles with optional AES-GCM password encryption, public set copying between profiles, and full profile JSON export/import (including selective set import).
- **Sharing & Offline PWA**: Installable PWA, Drag & Drop `.json`/`.csv`/`.tsv`/`.txt` import, in-app QR scanner supporting animated multi-part QR codes and direct WebRTC P2P transfers over Wi-Fi.
- **Localization & Themes**: 6 UI languages (`en`, `pl`, `fr`, `de`, `es`, `ko`), Dark/Light mode, and 6 accent colors.

## Development

```bash
npm install
npm run dev
```

## Testing & Build

```bash
npm test
npm run build
```

## GitHub Pages Deployment

The repository includes `.github/workflows/deploy.yml`. Enable **Settings -> Pages -> Source: GitHub Actions** in your GitHub repository to automatically test, build, and deploy `dist/` on every push to `main`.
