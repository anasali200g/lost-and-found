# University Lost & Found — C++17 Backend

Plain C++17 REST API and static file server using single-header `cpp-httplib` and `nlohmann/json`, backed by hand-written data structures (`HashTable`, `LinkedList`, `Queue`).

## Folder Structure

```text
backend/
├── include/
│   ├── linked_list.h     # Hand-written singly linked list (head/tail pointers)
│   ├── queue.h           # Hand-written FIFO queue built on LinkedList
│   ├── hash_table.h      # Separate-chaining hash table (string keys, live loadFactor, prime rehash)
│   └── models.h          # Item, Claim, MatchResult structs, keyword extractor, scoring helper
├── src/
│   └── main.cpp          # cpp-httplib REST server, CORS, seeding, and ../web static serving
├── vendor/
│   ├── httplib.h         # cpp-httplib single header
│   └── json.hpp          # nlohmann/json single header
├── data/
│   └── data.json         # Auto-created persistent storage (items + FIFO claims)
├── build.bat             # Downloads missing vendor headers and compiles lostfound.exe
├── run.bat               # Starts lostfound.exe on http://localhost:8080
├── README.md
└── ORAL_DISCUSSION.md
```

## Prerequisites (Windows)

- MinGW-w64 `g++` (C++17 support) on `PATH`
- `vendor/httplib.h` and `vendor/json.hpp` (automatically downloaded by `build.bat` if missing)

## Build & Run

```bat
cd d:\project\backend
build.bat
run.bat
```

Or compile directly in one command:

```bat
g++ -std=c++17 -O2 -Wall -Wextra -Iinclude -Ivendor src\main.cpp -o lostfound.exe -lws2_32 -pthread
```

Once running, open `http://localhost:8080/` in your browser. Default admin key is `admin123` (override via `LOSTFOUND_ADMIN_KEY` environment variable).

## API Endpoints

| Method | Endpoint | Auth | Response |
| --- | --- | --- | --- |
| `GET` | `/api/stats` | Public | `{ lost, found, matched, returned, pending, loadFactor }` |
| `GET` | `/api/items?type=&category=&status=` | Public | `{ items, count }` |
| `GET` | `/api/search?q=` | Public | `{ items, count }` |
| `POST` | `/api/items` | Public | `201` `{ item, matches }` |
| `GET` | `/api/items/{id}` | Public | Item object (`404` if missing) |
| `GET` | `/api/items/{id}/matches` | Public | `{ itemId, matches: [{ itemId, score, item, reasons }], count }` |
| `PUT` | `/api/items/{id}` | Public | Updated item object (`404` if missing) |
| `DELETE` | `/api/items/{id}` | Public | `{ deleted: true, itemId }` |
| `POST` | `/api/claims` | Public | `201` `{ claim: { ..., position } }` |
| `GET` | `/api/claims/pending` | `X-Admin-Key` | FIFO array of pending claims with 1-based `position` |
| `POST` | `/api/claims/process` | `X-Admin-Key` | `{ claim: { id, status }, item: { id, status } \| null }` |
