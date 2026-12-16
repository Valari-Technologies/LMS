package com.onetutor.common;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

/**
 * Builds a {@link Pageable} with the page size clamped to a sane upper bound,
 * so a client cannot force an unbounded query (e.g. ?size=100000) against the database.
 */
public final class Paging {

    public static final int MAX_SIZE = 100;

    private Paging() {
    }

    public static Pageable of(int page, int size) {
        // Only cap the upper bound; leave page/size lower-bound validation to
        // PageRequest.of itself (it throws IllegalArgumentException -> 400 for
        // page < 0 or size < 1, which callers already rely on).
        int safeSize = Math.min(size, MAX_SIZE);
        return PageRequest.of(page, safeSize);
    }

    public static Pageable of(int page, int size, Sort sort) {
        int safeSize = Math.min(size, MAX_SIZE);
        return PageRequest.of(page, safeSize, sort);
    }
}
