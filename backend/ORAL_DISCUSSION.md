# Oral Discussion Guide — Lost & Found C++17 Backend

## 1. File-by-File Overview

- **`include/linked_list.h` (`LinkedList<T>`)**
  - Singly linked list maintaining `head_`, `tail_`, and `count_`.
  - Keeping a `tail_` pointer makes `push_back()` **O(1)** instead of **O(n)**, which is essential so our FIFO queue never scans the entire list on every claim submission.
  - Implements full Rule of 5 (destructor, copy/move constructors and assignment operators) so dynamic `Node` allocations never leak.

- **`include/queue.h` (`Queue<T>`)**
  - FIFO (First-In, First-Out) adapter composed on top of `LinkedList<T>`.
  - `enqueue()` calls `list_.push_back()`, `dequeue()` reads `list_.front()` and calls `list_.pop_front()`, and `peek()` reads `list_.front()` — all **O(1)**.
  - Enforces fair claim processing: only the head claim can be approved or rejected by an admin.

- **`include/hash_table.h` (`HashTable<V>`)**
  - Hand-written hash table mapping `std::string` keys (such as `std::to_string(item.id)`) to `V` values.
  - Uses **FNV-1a** hashing (`hash = (hash ^ byte) * 1099511628211ULL`) and **separate chaining** (`Entry** buckets_`, where each bucket is a linked list of `Entry*` nodes).
  - Tracks `load_factor() = size_ / capacity_`. When adding a new key would push the load factor to **`>= 0.75`**, it automatically resizes (`rehash()`) to the next prime capacity (`capacity_ * 2 + 1` rounded up to a prime) and re-links existing nodes.

- **`include/models.h`**
  - Plain structs `Item`, `Claim`, and `MatchResult`, JSON serialization (`item_to_json`, `claim_to_json`), validation helpers, keyword extraction (`extract_keywords`), and weighted match scoring (`score_pair`).

- **`src/main.cpp`**
  - `LostFoundStore` encapsulates `HashTable<Item> itemsById_`, `Queue<Claim> pendingClaims_`, ID counters, and a `std::mutex` for thread safety across `cpp-httplib` worker threads.
  - Persists state automatically to `data/data.json` (atomic `.tmp` write + rename on every create/update/delete/claim/process) and loads it on startup, falling back to 8 seeded items and 2 pending claims on the first run.
  - Registers all `/api/*` REST routes, handles CORS (`OPTIONS` preflight + `Access-Control-Allow-*` headers), and mounts `../web` at `/`.

---

## 2. Likely Oral Discussion Questions & Answers

### Q1: Why use a Hash Table for items instead of an array or linked list?
- Looking up an item by ID (`GET /api/items/{id}`, `PUT`, `DELETE`, or validating `itemId` in `POST /api/claims`) happens on almost every request.
- In an array or linked list, lookup by ID takes **O(n)** time.
- With a hash table (`HashTable<Item>`), average lookup, insertion, and deletion are **O(1)**.

### Q2: Why use a Singly Linked List for the Queue instead of a fixed array or `std::vector`?
- Removing from the front (`pop_front` / `dequeue`) of a contiguous array or `std::vector` requires shifting every remaining element left (**O(n)**), or implementing a circular buffer that must resize when full.
- A singly linked list with `head_` and `tail_` pointers supports **O(1)** `enqueue` at the tail and **O(1)** `dequeue` at the head without shifting elements or wasting unused capacity, and grows dynamically for any number of claims.

### Q3: What does the Load Factor mean, and why rehash at `0.75`?
- **Load factor ($\alpha = n / m$)** is the ratio of stored entries ($n$) to total bucket slots ($m$).
- It represents the average chain length per bucket. As $\alpha$ grows, collisions become more frequent and lookup degrades toward $O(n)$.
- Setting the threshold at `0.75` balances memory efficiency against speed: before chains get long, we roughly double the bucket array to a prime capacity (`19 -> 41 -> 83 -> ...`), keeping average lookup time **O(1)**.
- Prime capacities reduce clustering when keys share patterns modulo powers of 2.

### Q4: How do you handle Hash Collisions?
- Using **separate chaining**: each bucket holds a pointer (`Entry*`) to the head of a singly linked list of entries that hashed to the same index (`fnv1a_hash(key) % capacity_`).
- When a collision occurs, the new `Entry` is prepended to that bucket's chain in **O(1)** time. During `get()` or `remove()`, we walk only that bucket's short chain comparing `cur->key == key`.

### Q5: What is the Time & Space Complexity of each operation?
| Operation | Data Structure | Average | Worst Case |
| --- | --- | --- | --- |
| `get_item(id)` | `HashTable` | $O(1)$ | $O(n)$ (all keys in one bucket) |
| `create_item` (insert) | `HashTable` | $O(1)$ amortized | $O(n)$ (on rehash) |
| `delete_item(id)` | `HashTable` + `Queue` | $O(c)$ ($c$ = pending claims) | $O(n + c)$ |
| `enqueue` (new claim) | `Queue` (`LinkedList`) | $O(1)$ | $O(1)$ |
| `dequeue` (process head) | `Queue` (`LinkedList`) | $O(1)$ | $O(1)$ |
| `get_pending_claims` | `Queue` traversal | $O(c)$ | $O(c)$ |
| `list_items` / `search_items` / `matches` | `HashTable` scan | $O(n)$ | $O(n)$ |

### Q6: Why do you need a `std::mutex` in `LostFoundStore`?
- `cpp-httplib` dispatches incoming HTTP requests concurrently across a worker thread pool.
- Without `std::lock_guard<std::mutex>`, simultaneous writes (e.g., two users calling `POST /api/items` or `POST /api/claims/process` at the same time) would cause race conditions on `HashTable` bucket pointers, `LinkedList` `head_`/`tail_`, and ID counters.

### Q7: How does the matching score work?
- Only opposite-type items (`LOST` vs `FOUND`, excluding `RETURNED`) are compared, and only scores $\ge 50$ are suggested, sorted descending:
  - Same `category`: **+40**
  - Exact `location`: **+25** (partial substring match: **+12**)
  - `date` within 1 day: **+15** (within 7 days: **+8**)
  - Shared `keywords`: **+5** per keyword, capped at **+20**
