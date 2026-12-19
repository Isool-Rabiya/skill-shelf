# Skill Shelf

A course finder: search 250 short courses by words, category and level, sort them, and move through them a page at a time. The search box waits for a pause before it asks, and the address bar keeps the search.

**Live app:** PASTE YOUR RENDER LINK HERE

**Built for:** Workora Full Stack Development, Task 7 (Live Query Filter System)

![Screenshot of the app](screenshot.png)

## What it does

- Search by words in the title, summary, teacher and topics; every word must match
- Category checkboxes (several at once) with live counts, a level filter and four sort orders
- Pages of 12 with numbered page buttons, and a link to any page that works
- The search box waits for a pause in typing (debounce) and cancels answers it no longer needs
- Loading, empty and error states, and cards that fit any screen
- Unit tests for the page helpers (npm test) and API checks (npm run check)

## Start it on your computer

1. Install Node.js 22 or newer.
2. In this folder, run `npm install`.
3. Run `npm run dev` and open http://localhost:3000.
4. Run `npm test` for the unit tests, and `npm run check` (with the server running) for the API.
5. `npm run slow` starts the server with slow answers, to see the loading state.

## API

| Method | Address | What it does |
|---|---|---|
| GET | /api/courses | One page of matching courses: `{ items, page, limit, total, totalPages, counts }`. Query: search, category (names joined by commas), level, sort, page, limit. 200 or 400 |
| GET | /api/categories | Every category with its number of courses |

Every error comes back as JSON: `{ "error": "what went wrong" }`.

## How I checked it

- `npm run check` runs check-api.mjs against the running server (add a URL to test the live app).
- I tested the search, category and level filters, sorting and pagination manually. I also checked that the loading and empty states work correctly.

## What this project taught me

I learned how to build a live search system using JavaScript and APIs. Implementing debounce and cancelling old requests was challenging, but it helped me understand how to manage multiple API requests. Next, I would like to improve the user interface and add more features.
