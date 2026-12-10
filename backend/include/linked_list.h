#pragma once

#include <cstddef>
#include <stdexcept>
#include <utility>

/**
 * Hand-written singly linked list with head and tail pointers.
 * Supports O(1) push_back, push_front, pop_front, and size lookup.
 */
template <typename T>
class LinkedList {
private:
    struct Node {
        T data;
        Node* next;
        explicit Node(const T& value) : data(value), next(nullptr) {}
        explicit Node(T&& value) : data(std::move(value)), next(nullptr) {}
    };

    Node* head_ = nullptr;
    Node* tail_ = nullptr;
    std::size_t count_ = 0;

    void copy_from(const LinkedList& other) {
        for (Node* cur = other.head_; cur != nullptr; cur = cur->next) {
            push_back(cur->data);
        }
    }

public:
    LinkedList() = default;

    ~LinkedList() {
        clear();
    }

    LinkedList(const LinkedList& other) {
        copy_from(other);
    }

    LinkedList& operator=(const LinkedList& other) {
        if (this != &other) {
            clear();
            copy_from(other);
        }
        return *this;
    }

    LinkedList(LinkedList&& other) noexcept
        : head_(other.head_), tail_(other.tail_), count_(other.count_) {
        other.head_ = nullptr;
        other.tail_ = nullptr;
        other.count_ = 0;
    }

    LinkedList& operator=(LinkedList&& other) noexcept {
        if (this != &other) {
            clear();
            head_ = other.head_;
            tail_ = other.tail_;
            count_ = other.count_;
            other.head_ = nullptr;
            other.tail_ = nullptr;
            other.count_ = 0;
        }
        return *this;
    }

    void push_back(const T& value) {
        Node* node = new Node(value);
        if (tail_ == nullptr) {
            head_ = tail_ = node;
        } else {
            tail_->next = node;
            tail_ = node;
        }
        ++count_;
    }

    void push_front(const T& value) {
        Node* node = new Node(value);
        node->next = head_;
        head_ = node;
        if (tail_ == nullptr) {
            tail_ = node;
        }
        ++count_;
    }

    void pop_front() {
        if (head_ == nullptr) {
            throw std::runtime_error("Cannot pop_front from an empty LinkedList");
        }
        Node* doomed = head_;
        head_ = head_->next;
        if (head_ == nullptr) {
            tail_ = nullptr;
        }
        delete doomed;
        --count_;
    }

    T& front() {
        if (head_ == nullptr) {
            throw std::runtime_error("LinkedList is empty");
        }
        return head_->data;
    }

    const T& front() const {
        if (head_ == nullptr) {
            throw std::runtime_error("LinkedList is empty");
        }
        return head_->data;
    }

    bool empty() const {
        return count_ == 0;
    }

    std::size_t size() const {
        return count_;
    }

    void clear() {
        Node* cur = head_;
        while (cur != nullptr) {
            Node* next = cur->next;
            delete cur;
            cur = next;
        }
        head_ = nullptr;
        tail_ = nullptr;
        count_ = 0;
    }

    template <typename Predicate>
    std::size_t remove_if(Predicate pred) {
        std::size_t removed = 0;
        Node* prev = nullptr;
        Node* cur = head_;
        while (cur != nullptr) {
            if (pred(cur->data)) {
                Node* doomed = cur;
                cur = cur->next;
                if (prev == nullptr) {
                    head_ = cur;
                } else {
                    prev->next = cur;
                }
                if (doomed == tail_) {
                    tail_ = prev;
                }
                delete doomed;
                --count_;
                ++removed;
            } else {
                prev = cur;
                cur = cur->next;
            }
        }
        return removed;
    }

    template <typename Callback>
    void for_each(Callback fn) {
        for (Node* cur = head_; cur != nullptr; cur = cur->next) {
            fn(cur->data);
        }
    }

    template <typename Callback>
    void for_each(Callback fn) const {
        for (const Node* cur = head_; cur != nullptr; cur = cur->next) {
            fn(cur->data);
        }
    }
};
