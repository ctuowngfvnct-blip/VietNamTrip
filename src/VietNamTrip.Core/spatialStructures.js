// Data structures used by Attach and Place Search (docs/spec.md, section 8; BR section 9):
// - MinHeap: binary heap supporting O(N log K) Top-K nearest-neighbor selection.
// - PrefixTrie: accent-insensitive Vietnamese prefix trie for O(L + M) autocomplete.

/** Binary heap ordered by comparator `(a, b) => number` (negative means `a` has higher priority). */
export class MinHeap {
    constructor(compareFn = (a, b) => a - b) {
        this._compare = compareFn;
        this._items = [];
    }

    get size() {
        return this._items.length;
    }

    peek() {
        return this._items[0] ?? null;
    }

    push(value) {
        this._items.push(value);
        this._siftUp(this._items.length - 1);
    }

    pop() {
        if (this._items.length === 0) return null;
        const top = this._items[0];
        const last = this._items.pop();
        if (this._items.length > 0) {
            this._items[0] = last;
            this._siftDown(0);
        }
        return top;
    }

    _siftUp(idx) {
        let cur = idx;
        while (cur > 0) {
            const parent = (cur - 1) >> 1;
            if (this._compare(this._items[cur], this._items[parent]) >= 0) break;
            [this._items[cur], this._items[parent]] = [this._items[parent], this._items[cur]];
            cur = parent;
        }
    }

    _siftDown(idx) {
        let cur = idx;
        const n = this._items.length;
        while (true) {
            const left = cur * 2 + 1;
            const right = left + 1;
            let best = cur;
            if (left < n && this._compare(this._items[left], this._items[best]) < 0) best = left;
            if (right < n && this._compare(this._items[right], this._items[best]) < 0) best = right;
            if (best === cur) break;
            [this._items[cur], this._items[best]] = [this._items[best], this._items[cur]];
            cur = best;
        }
    }
}

/**
 * Select the K nearest candidate POIs using a bounded max-heap in O(N log K) time.
 * @param {Object|null} originPoi
 * @param {Object[]} candidates
 * @param {number} k
 * @param {(from: Object, to: Object) => { minutes: number, km: number }} travelFn
 * @returns {Array<{ poi: Object, minutes: number, km: number }>}
 */
export function topKNearest(originPoi, candidates, k, travelFn) {
    if (!originPoi || !Array.isArray(candidates) || k <= 0) return [];
    // Invert comparator so heap root holds the worst (largest minutes) among the top K.
    const worstFirst = new MinHeap((a, b) => {
        if (b.minutes !== a.minutes) return b.minutes - a.minutes;
        if (b.km !== a.km) return b.km - a.km;
        return a.poi.id > b.poi.id ? -1 : a.poi.id < b.poi.id ? 1 : 0;
    });

    for (const poi of candidates) {
        if (!poi || poi.id === originPoi.id) continue;
        const info = travelFn(originPoi, poi);
        const entry = { poi, minutes: info.minutes, km: info.km };
        if (worstFirst.size < k) {
            worstFirst.push(entry);
        } else {
            const top = worstFirst.peek();
            if (entry.minutes < top.minutes || (entry.minutes === top.minutes && entry.poi.id < top.poi.id)) {
                worstFirst.pop();
                worstFirst.push(entry);
            }
        }
    }
    const result = [];
    while (worstFirst.size > 0) result.push(worstFirst.pop());
    return result.reverse();
}

/** Normalize Vietnamese text (remove accents, lowercase) for prefix search. */
export function normalizeViText(text) {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/** Accent-insensitive Trie indexing POIs by name for fast prefix autocomplete. */
export class PrefixTrie {
    constructor() {
        this._root = { children: new Map(), items: [] };
    }

    insert(label, item) {
        const key = normalizeViText(label);
        if (!key) return;
        let node = this._root;
        for (const ch of key) {
            if (!node.children.has(ch)) {
                node.children.set(ch, { children: new Map(), items: [] });
            }
            node = node.children.get(ch);
        }
        node.items.push(item);
    }

    insertWordSuffixes(label, item) {
        const words = normalizeViText(label).split(" ").filter(Boolean);
        for (let i = 0; i < words.length; i++) {
            this.insert(words.slice(i).join(" "), item);
        }
    }

    searchPrefix(query, limit = 10) {
        const prefix = normalizeViText(query);
        if (!prefix) return [];
        let node = this._root;
        for (const ch of prefix) {
            node = node.children.get(ch);
            if (!node) return [];
        }
        const results = [];
        const seen = new Set();
        const stack = [node];
        while (stack.length > 0 && results.length < limit) {
            const cur = stack.pop();
            for (const item of cur.items) {
                const key = item?.id ?? item;
                if (seen.has(key)) continue;
                seen.add(key);
                results.push(item);
                if (results.length >= limit) break;
            }
            for (const child of [...cur.children.values()].reverse()) {
                stack.push(child);
            }
        }
        return results;
    }
}
