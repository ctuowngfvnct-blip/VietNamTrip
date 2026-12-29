# VietNamTrip – Game Progress

> **Lưu ý:** Tài liệu này chỉ mô tả riêng **Game ghép hình 3×3 & Wishlist**. Xem tiến độ tổng thể của toàn dự án tại [`../PROGRESS.md`](../PROGRESS.md).

## 1. Overview

This document describes the puzzle game logic and player progress system.

The game uses a 3x3 sliding puzzle. Players complete a province by arranging all tiles into the correct order.

## 2. Puzzle Logic

- The puzzle contains 9 tiles, numbered from 1 to 8 and one empty tile (0).
- The initial solved state is `[1, 2, 3, 4, 5, 6, 7, 8, 0]`.
- Fisher-Yates Shuffle is used to shuffle the puzzle.
- A fixed seed makes the shuffle reproducible.
- Only tiles adjacent to the empty tile can move.
- The game checks whether the puzzle is solved after each valid move.

## 3. Province Unlocking

In Core (`src/VietNamTrip.Core/progress.js`), demo provinces unlock sequentially in the order defined in `data/provinces.json`. The first demo province is unlocked by default, and completing one unlocks the next:

1. Lâm Đồng (`lam_dong`)
2. Thái Nguyên (`thai_nguyen`)
3. Bắc Ninh (`bac_ninh`)
4. Quảng Ninh (`quang_ninh`)
5. Ninh Bình (`ninh_binh`)

The `is_demo` field marks membership in this five-province demo sequence, not player unlock progress.

On the current Web UI (`web/provinceGame.js` & `web/map.js`), all **34 provinces** are unlocked for free-order clicking and planning (with a **Quick solve** button enabled via `HIEN_NUT_GIAI_NHANH = true` for demos), and puzzle progress resets on each page reload (`resetProgress()`, while preserving Wishlist).

## 4. Progress Persistence

Completed province IDs are stored in browser `localStorage` using the key:

`vietnamtrip_progress`

The progress system supports:

- Saving completed provinces.
- Loading saved progress.
- Preventing duplicate completed province IDs.
- Returning an empty list when no valid saved progress exists.

## 5. Game Logic

The main game functions are:

- `startGame()` – starts a game for an unlocked province.
- `playMove()` – processes a tile movement and checks for victory.
- `createPuzzle()` – creates the solved puzzle.
- `shufflePuzzle()` – shuffles the puzzle using a seed.
- `moveTile()` – moves a valid adjacent tile.
- `isPuzzleSolved()` – checks whether the puzzle is complete.

## 6. Testing

Tests are written using Vitest.

Run all tests with:

`npm test`

Current test coverage includes **34 Vitest test files** across the project, including `puzzle.test.js`, `game.test.js`, `progress.test.js`, `provinceGame.test.js`, and `wishlist.test.js`:

- Puzzle creation, inversion-parity solvability check, and seeded Fisher-Yates shuffling.
- Valid and invalid tile movements.
- Puzzle completion and Quick solve adapter.
- Province unlocking (sequential Core rules and free-order 34-province UI adapter).
- Progress saving and loading.
- Preventing moves after the puzzle is solved.

*(On Windows PowerShell, run `npm.cmd test` or `npx vitest run --fileParallelism=false` if parallel runs hit the default 5s timeout on `shortestPaths.test.js`.)*

## 7. Wishlist

The Wishlist system allows players to save their favorite Points of Interest (POIs).

Wishlist data is stored in browser `localStorage` using the key:

`vietnamtrip_wishlist`

The Wishlist system supports:

- Adding a POI to the wishlist by starring it.
- Removing a POI by starring it again.
- Saving and loading wishlist POI IDs.
- Removing duplicate POI IDs.
- Limiting the wishlist to a maximum of 30 POIs.
- Returning an empty array when stored data is corrupted.
- Notifying subscribed listeners when the wishlist changes using the Observer pattern.
- Unsubscribing listeners from wishlist updates.
- Converting wishlist IDs into a TripProfile wishlist using `toProfileWishlist()`.
- Including only existing POIs belonging to plannable provinces.
- Removing duplicate IDs and sorting the resulting POI IDs.

Main functions in `src/VietNamTrip.Core/wishlist.js`:

- `loadWishlist()` – loads saved wishlist IDs.
- `saveWishlist()` – saves and deduplicates wishlist IDs.
- `toggleStar()` – adds or removes a POI and notifies listeners.
- `isStarred()` – checks whether a POI is starred.
- `subscribeWishlist()` – subscribes to wishlist updates.
- `toProfileWishlist()` – converts valid starred POIs into a TripProfile wishlist.

Tests are located in `tests/VietNamTrip.Tests/wishlist.test.js` (part of the 34-file Vitest suite).
