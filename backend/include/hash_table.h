#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

/**
 * Hand-written Hash Table using separate chaining (linked buckets),
 * std::string keys, FNV-1a hashing, live load factor tracking,
 * and automatic prime-capacity rehashing when load >= 0.75.
 */
template <typename V>
class HashTable {
private:
    struct Entry {
        std::string key;
        V value;
        Entry* next;
        Entry(const std::string& k, const V& v) : key(k), value(v), next(nullptr) {}
    };

    static constexpr double MAX_LOAD_FACTOR = 0.75;
    static constexpr std::size_t INITIAL_CAPACITY = 19;

    Entry** buckets_ = nullptr;
    std::size_t capacity_ = 0;
    std::size_t size_ = 0;

    static std::size_t fnv1a_hash(const std::string& key) {
        std::size_t hash = static_cast<std::size_t>(14695981039346656037ULL);
        for (unsigned char ch : key) {
            hash ^= static_cast<std::size_t>(ch);
            hash *= static_cast<std::size_t>(1099511628211ULL);
        }
        return hash;
    }

    static bool is_prime(std::size_t n) {
        if (n < 2) return false;
        if (n == 2 || n == 3) return true;
        if (n % 2 == 0 || n % 3 == 0) return false;
        for (std::size_t i = 5; i * i <= n; i += 6) {
            if (n % i == 0 || n % (i + 2) == 0) return false;
        }
        return true;
    }

    static std::size_t next_prime(std::size_t n) {
        while (!is_prime(n)) {
            ++n;
        }
        return n;
    }

    void allocate_buckets(std::size_t cap) {
        capacity_ = cap;
        buckets_ = new Entry*[capacity_];
        for (std::size_t i = 0; i < capacity_; ++i) {
            buckets_[i] = nullptr;
        }
    }

    void rehash(std::size_t new_cap) {
        Entry** new_buckets = new Entry*[new_cap];
        for (std::size_t i = 0; i < new_cap; ++i) {
            new_buckets[i] = nullptr;
        }

        for (std::size_t i = 0; i < capacity_; ++i) {
            Entry* cur = buckets_[i];
            while (cur != nullptr) {
                Entry* next = cur->next;
                std::size_t idx = fnv1a_hash(cur->key) % new_cap;
                cur->next = new_buckets[idx];
                new_buckets[idx] = cur;
                cur = next;
            }
        }

        delete[] buckets_;
        buckets_ = new_buckets;
        capacity_ = new_cap;
    }

    void copy_from(const HashTable& other) {
        allocate_buckets(other.capacity_ > 0 ? other.capacity_ : INITIAL_CAPACITY);
        size_ = 0;
        for (std::size_t i = 0; i < other.capacity_; ++i) {
            for (Entry* cur = other.buckets_[i]; cur != nullptr; cur = cur->next) {
                put(cur->key, cur->value);
            }
        }
    }

public:
    explicit HashTable(std::size_t initial_capacity = INITIAL_CAPACITY) {
        allocate_buckets(next_prime(initial_capacity < 7 ? 7 : initial_capacity));
    }

    ~HashTable() {
        clear();
        delete[] buckets_;
        buckets_ = nullptr;
        capacity_ = 0;
    }

    HashTable(const HashTable& other) {
        copy_from(other);
    }

    HashTable& operator=(const HashTable& other) {
        if (this != &other) {
            clear();
            delete[] buckets_;
            copy_from(other);
        }
        return *this;
    }

    HashTable(HashTable&& other) noexcept
        : buckets_(other.buckets_), capacity_(other.capacity_), size_(other.size_) {
        other.buckets_ = nullptr;
        other.capacity_ = 0;
        other.size_ = 0;
    }

    HashTable& operator=(HashTable&& other) noexcept {
        if (this != &other) {
            clear();
            delete[] buckets_;
            buckets_ = other.buckets_;
            capacity_ = other.capacity_;
            size_ = other.size_;
            other.buckets_ = nullptr;
            other.capacity_ = 0;
            other.size_ = 0;
        }
        return *this;
    }

    void put(const std::string& key, const V& value) {
        std::size_t idx = fnv1a_hash(key) % capacity_;
        for (Entry* cur = buckets_[idx]; cur != nullptr; cur = cur->next) {
            if (cur->key == key) {
                cur->value = value;
                return;
            }
        }

        double projected_load = static_cast<double>(size_ + 1) / static_cast<double>(capacity_);
        if (projected_load >= MAX_LOAD_FACTOR) {
            rehash(next_prime(capacity_ * 2 + 1));
            idx = fnv1a_hash(key) % capacity_;
        }

        Entry* node = new Entry(key, value);
        node->next = buckets_[idx];
        buckets_[idx] = node;
        ++size_;
    }

    V* get(const std::string& key) {
        std::size_t idx = fnv1a_hash(key) % capacity_;
        for (Entry* cur = buckets_[idx]; cur != nullptr; cur = cur->next) {
            if (cur->key == key) {
                return &cur->value;
            }
        }
        return nullptr;
    }

    const V* get(const std::string& key) const {
        std::size_t idx = fnv1a_hash(key) % capacity_;
        for (const Entry* cur = buckets_[idx]; cur != nullptr; cur = cur->next) {
            if (cur->key == key) {
                return &cur->value;
            }
        }
        return nullptr;
    }

    bool contains(const std::string& key) const {
        return get(key) != nullptr;
    }

    bool remove(const std::string& key) {
        std::size_t idx = fnv1a_hash(key) % capacity_;
        Entry* prev = nullptr;
        Entry* cur = buckets_[idx];
        while (cur != nullptr) {
            if (cur->key == key) {
                if (prev == nullptr) {
                    buckets_[idx] = cur->next;
                } else {
                    prev->next = cur->next;
                }
                delete cur;
                --size_;
                return true;
            }
            prev = cur;
            cur = cur->next;
        }
        return false;
    }

    std::size_t size() const {
        return size_;
    }

    std::size_t capacity() const {
        return capacity_;
    }

    double load_factor() const {
        if (capacity_ == 0) return 0.0;
        return static_cast<double>(size_) / static_cast<double>(capacity_);
    }

    std::size_t collision_count() const {
        std::size_t collisions = 0;
        for (std::size_t i = 0; i < capacity_; ++i) {
            std::size_t chain_len = 0;
            for (const Entry* cur = buckets_[i]; cur != nullptr; cur = cur->next) {
                ++chain_len;
            }
            if (chain_len > 1) {
                collisions += (chain_len - 1);
            }
        }
        return collisions;
    }

    void clear() {
        if (buckets_ == nullptr) return;
        for (std::size_t i = 0; i < capacity_; ++i) {
            Entry* cur = buckets_[i];
            while (cur != nullptr) {
                Entry* next = cur->next;
                delete cur;
                cur = next;
            }
            buckets_[i] = nullptr;
        }
        size_ = 0;
    }

    template <typename Callback>
    void for_each(Callback fn) {
        for (std::size_t i = 0; i < capacity_; ++i) {
            for (Entry* cur = buckets_[i]; cur != nullptr; cur = cur->next) {
                fn(cur->key, cur->value);
            }
        }
    }

    template <typename Callback>
    void for_each(Callback fn) const {
        for (std::size_t i = 0; i < capacity_; ++i) {
            for (const Entry* cur = buckets_[i]; cur != nullptr; cur = cur->next) {
                fn(cur->key, cur->value);
            }
        }
    }
};
