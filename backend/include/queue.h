#pragma once

#include "linked_list.h"
#include <cstddef>
#include <stdexcept>

/**
 * Hand-written FIFO queue built on top of our singly LinkedList.
 * Enqueues at the tail in O(1) and dequeues from the head in O(1).
 */
template <typename T>
class Queue {
private:
    LinkedList<T> list_;

public:
    Queue() = default;

    void enqueue(const T& value) {
        list_.push_back(value);
    }

    T dequeue() {
        if (list_.empty()) {
            throw std::runtime_error("Cannot dequeue from an empty Queue");
        }
        T item = list_.front();
        list_.pop_front();
        return item;
    }

    T& peek() {
        if (list_.empty()) {
            throw std::runtime_error("Queue is empty");
        }
        return list_.front();
    }

    const T& peek() const {
        if (list_.empty()) {
            throw std::runtime_error("Queue is empty");
        }
        return list_.front();
    }

    bool empty() const {
        return list_.empty();
    }

    std::size_t size() const {
        return list_.size();
    }

    void clear() {
        list_.clear();
    }

    template <typename Predicate>
    std::size_t remove_if(Predicate pred) {
        return list_.remove_if(pred);
    }

    template <typename Callback>
    void for_each(Callback fn) {
        list_.for_each(fn);
    }

    template <typename Callback>
    void for_each(Callback fn) const {
        list_.for_each(fn);
    }
};
