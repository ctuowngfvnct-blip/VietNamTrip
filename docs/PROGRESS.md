# VietNamTrip – Game Progress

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

Provinces are unlocked in the order defined in `data/provinces.json`.

The first province is unlocked by default.

Completing a province unlocks the next province.

The first three provinces are:

1. Lam Dong (`lam_dong`)
2. Tuyen Quang (`tuyen_quang`)
3. Cao Bang (`cao_bang`)

The `is_demo` field in province data does not represent player unlock progress.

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

Current test coverage includes:

- Puzzle creation and shuffling.
- Valid and invalid tile movements.
- Puzzle completion.
- Province unlocking.
- Progress saving and loading.
- Preventing moves after the puzzle is solved.

Latest test result: 25 tests passed.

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

Tests are located in `tests/VietNamTrip.Tests/wishlist.test.js`.

Wishlist test result: 15 tests passed.
