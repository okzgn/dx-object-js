/**
 * @fileoverview DXObject — Recursive Proxy with safe auto-vivification.
 * Creates a deeply observable proxy around a plain object. Reading any nested
 * path — even one that does not exist yet — returns a lightweight "ghost" proxy
 * that materialises the full path in the real target the moment a value is
 * assigned to it. Every mutation (assignment, deletion or mutator method call)
 * fires the `onMutation` callback with the full path and the new value.
 * @module DXObject
 */

// ─── Payload types ───────────────────────────────────────────────────────────

/**
 * Metadata object emitted by `onMutation` when a mutator method is called.
 * Built-in mutators are `push`, `pop`, `shift`, `unshift`, `splice`, `sort` and
 * `reverse` on arrays, `set`, `delete` and `clear` on `Map`, `add`, `delete` and
 * `clear` on `Set`, and the `set*` methods on `Date`. Any other method can be
 * added through the `arrayMutators` option.
 *
 * @typedef {Object} MethodMutationPayload
 * @property {string}  method - Name of the mutator method that was called.
 * @property {any[]}   args   - Arguments that were passed to the method
 *   (unwrapped: proxies are replaced by their raw objects).
 * @property {any}     result - Return value produced by the method.
 *
 * @example
 * // form.tags.push('admin') emits:
 * { method: 'push', args: ['admin'], result: 1 }
 *
 * // form.scores.splice(1, 2) emits:
 * { method: 'splice', args: [1, 2], result: ['b', 'c'] }
 */

/**
 * Metadata object emitted by `onMutation` when a property was deleted.
 *
 * @typedef {Object} PropertyDeletionPayload
 * @property {string}  property - Name of the deleted property.
 * @property {any}     value - Value of the property before deletion.
 *
 * @example
 * // form.field = 123
 * // delete form.field emits:
 * { property: 'field', value: 123 }
 */

// ─── Callback types ──────────────────────────────────────────────────────────

/**
 * Callback invoked after every successful mutation on the proxied target.
 *
 * The `payload` parameter carries different shapes depending on the mutation
 * kind:
 * - **Scalar assignment** (`form.user.name = 'Ana'`): `payload` is the raw
 *   assigned value (e.g. `'Ana'`). Proxies are unwrapped, so you always get the
 *   underlying object.
 * - **Mutator method** (`form.items.push(x)`): `payload` is a
 *   {@link MethodMutationPayload} object.
 * - **Deletion** (`delete form.name`): `payload` is a
 *   {@link PropertyDeletionPayload} object.
 *
 * If the callback throws, the error is routed to `onError` and the mutation
 * itself is not affected (it has already been applied).
 *
 * @callback OnMutationCallback
 * @param {string[]}               path        - Full key path to the mutated
 *   property, one string per level (e.g. `['user', 'address', 'city']`). For a
 *   mutator method it is the path of the array / Map / Set / Date itself.
 * @param {any|MethodMutationPayload|PropertyDeletionPayload} payload   - New
 *   scalar value, mutator-method metadata or property deletion metadata.
 * @param {Proxy}                  parentProxy - Proxy wrapping the object that
 *   was mutated: the direct parent of the key for assignments and deletions,
 *   the array / Map / Set / Date itself for mutator methods.
 * @param {Object}                 root        - The original unwrapped target
 *   passed to `DXObject`.
 * @returns {void}
 */

/**
 * Callback invoked when DXObject intercepts an invalid or dangerous operation.
 * Defaults to `console.error` when not provided. Every blocked operation is
 * reported through it and then dropped without throwing, except the few that
 * JavaScript forces to fail (`Object.freeze` and `Object.defineProperty` on a ghost,
 * and defining a non-configurable `__proto__`, `constructor` or `prototype`).
 *
 * @callback OnErrorCallback
 * @param {string} message - Human-readable description of the problem.
 * @param {Object} [context] - Optional structured context (varies by error
 *   kind — see individual call sites for the exact shape).
 * @returns {void}
 */

/**
 * Callback invoked every time a property that doesn't exist is accessed in an
 * object of the tree.
 *
 * @callback OnUndefinedCallback
 * @param {string[]}               path        - Full key path to the accessed
 *   non-existent property (e.g. `['form', 'fields', 'notFound']`).
 * @param {Proxy}                  parentProxy - Proxy wrapping the direct
 *   parent object of the non-existent property.
 * @param {Object}                 root        - The original unwrapped target
 *   passed to `DXObject`.
 * @returns {any} Return a value to override the default Ghost Proxy creation.
 * If `undefined` is returned, the default Ghost Proxy is created.
 */

/**
 * Configuration object accepted as the second argument of `DXObject`.
 *
 * @typedef {Object} DXObjectOptions
 * @property {OnMutationCallback} [onMutation] - Called after every successful
 *   mutation. Omit to use DXObject purely for auto-vivification without
 *   observation.
 * @property {OnUndefinedCallback} [onUndefined] - Called every time a property
 *   that doesn't exist is accessed. If this function returns a value other than
 *   undefined, that value will be returned instead of creating a Ghost Proxy.
 * @property {OnErrorCallback}    [onError]    - Called when DXObject blocks a
 *   dangerous operation (Prototype Pollution, depth overflow, etc.) or when one
 *   of your callbacks throws. Defaults to `console.error`.
 * @property {string[]}           [arrayMutators=[]]   Additional method names to
 *   intercept alongside the built-in mutators (see {@link MethodMutationPayload}).
 *   Useful for custom subclasses or polyfilled methods that mutate in-place
 *   without triggering the `set` trap (e.g. `fill`, `copyWithin`).
 * @property {number}             [depth=10]   - Maximum length of any path that
 *   may be created through ghosts, counted from the root (`items.push(x)` counts
 *   like `items[0] = x`). Writes that would exceed it are dropped and reported
 *   through `onError`. Clamped to
 *   `[1, 100]`; a numeric string counts as its number and anything else falls
 *   back to `10`. Useful for preventing runaway paths from untrusted data.
 * @property {boolean}            [skipUnchanged=false] - When `true`, assigning
 *   a value that is `Object.is`-equal to the one already stored under an
 *   existing key does not fire `onMutation`.
 */

// ─── Implementation ──────────────────────────────────────────────────────────

// Every proxy handed out by any DXObject, with the raw object behind it. A ghost has
// one of the two marks below instead: it stands for `undefined` until something is
// changed through it, and then for the object that was changed.
// Only raw objects go in here: the values of a WeakMap outlive quick garbage
// collections, and anything that led back to a proxy would keep its whole tree alive.
const rawOf = new WeakMap();
const GHOST = {};
const DEEP_GHOST = {}; // at the depth limit: nothing can be written through it

// How many ghosts each object remembers. They are only kept so that repeated reads
// return the same one; without a limit, looking up ever-changing missing keys
// (e.g. ids in a dictionary) would grow memory for as long as the object lives.
const MAX_CACHED_GHOSTS = 1000;

// Returned by `readBelow` when there is nothing there (distinct from a stored
// `undefined`).
const NOT_FOUND = {};

const MAX_ARRAY_INDEX = 4294967294; // 2^32 - 2

// A longer array is taken for a sparse one, e.g. `seen[1700000000] = { … }`: only
// its keys are visited, because going through every index would take many seconds.
const MAX_DENSE_LENGTH = 1e7;

// Libraries and the runtime find out what a value is by reading a property that only
// their own objects have. A missing one must read as `undefined`: a ghost is truthy, so
// it would mean "yes, I am one of yours". By convention those names start with `__`
// (Vue, Angular, bundlers), `$$` (React) or `@@` (Immutable); these are the ones that don't.
const PROBE_KEYS = new Set(['then', 'toJSON', 'asymmetricMatch', 'nodeType']);
const PROBE_PREFIX = /^(?:__|\$\$|@@)/;

/** Tells whether `key` (a string) is a name that others read to identify a value. */
const isProbeKey = (key) => PROBE_KEYS.has(key) || PROBE_PREFIX.test(key);

const DEFAULT_ARRAY_MUTATORS = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse'];
const MAP_MUTATORS = ['set', 'delete', 'clear'];
const SET_MUTATORS = ['add', 'delete', 'clear'];
const DATE_MUTATORS = [
    'setDate', 'setFullYear', 'setHours', 'setMilliseconds', 'setMinutes', 'setMonth',
    'setSeconds', 'setTime', 'setUTCDate', 'setUTCFullYear', 'setUTCHours',
    'setUTCMilliseconds', 'setUTCMinutes', 'setUTCMonth', 'setUTCSeconds', 'setYear',
];

// Array methods that compare by identity: they must also find raw objects when
// the array hands out proxies, and the other way round.
const IDENTITY_SEARCH_METHODS = new Set(['includes', 'indexOf', 'lastIndexOf']);

/**
 * Returns true for the strings that are an index of an array (e.g. "0", "42").
 * A greater number, such as a timestamp, would be just a property of the array,
 * which JSON.stringify and the array methods ignore.
 */
const isValidArrayIndex = (key) => /^(0|[1-9]\d{0,9})$/.test(key) && Number(key) <= MAX_ARRAY_INDEX;

/** Returns true for keys that would corrupt the prototype chain. */
const isDangerousKey = (key) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');

/**
 * Returns true for plain objects and arrays — i.e. types that are safe to
 * proxy without binding their methods to the raw target. Native objects
 * (Date, Map, Set, RegExp …) and class instances keep their state in places a
 * proxy cannot reach (internal slots, private fields), so their methods and
 * accessors run against the raw target (see {@link createRealProxy}).
 *
 * The plain objects of another realm (an iframe, `vm`…) have an `Object.prototype`
 * of their own.
 *
 * @param {any} obj
 * @returns {boolean}
 */
const isPlainObjectOrArray = (obj) => {
    if (Array.isArray(obj)) return true;
    if (obj === null || typeof obj !== 'object') return false;
    const proto = Object.getPrototypeOf(obj);
    return proto === Object.prototype || proto === null
        || (Object.getPrototypeOf(proto) === null && hasOwn(proto, 'hasOwnProperty'));
};

/** Tells whether an accessor, own or inherited, answers for `obj[key]`. */
const isAccessor = (obj, key) => {
    for (let owner = obj; owner !== null; owner = Object.getPrototypeOf(owner)) {
        const descriptor = Object.getOwnPropertyDescriptor(owner, key);
        if (descriptor) return !('value' in descriptor);
    }
    return false;
};

/**
 * Tells whether `obj[key]` is both read-only and non-configurable. A proxy has to
 * hand out the stored value of such a property itself: anything else throws.
 */
const isFixed = (obj, key) => {
    const descriptor = Object.getOwnPropertyDescriptor(obj, key);
    return !!descriptor && descriptor.configurable === false && descriptor.writable === false;
};

/** Tells whether `obj[key]` will still be writable or configurable once `descriptor` is applied to it. */
const staysOpen = (obj, key, descriptor) => {
    const current = Object.getOwnPropertyDescriptor(obj, key);
    const is = (flag) => (hasOwn(descriptor, flag) ? descriptor[flag] === true : !!current && current[flag] === true);
    return is('configurable') || is('writable');
};

/**
 * Calls `visit(value, key)` with every object or function that a plain object, or the
 * elements of an array, hold, until it returns true. The accessors of an object are not run.
 *
 * @returns {boolean} Whether `visit` returned true.
 */
const someObjectIn = (container, visit) => {
    if (Array.isArray(container) && container.length <= MAX_DENSE_LENGTH) {
        for (let i = 0; i < container.length; i++) {
            const value = container[i];
            if (isObject(value) && visit(value, i)) return true;
        }
        return false;
    }
    return someObjectUnder(container, Object.keys(container), visit);
};

/** The same, only with what `container` holds under `keys`. */
const someObjectUnder = (container, keys, visit) => {
    for (let i = 0; i < keys.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(container, keys[i]);
        if (descriptor && isObject(descriptor.value) && visit(descriptor.value, keys[i])) return true;
    }
    return false;
};

/** The keys of an array that are not indexes. They always come after those. */
const namedKeysOf = (array) => {
    const keys = Object.keys(array);
    let first = keys.length;
    while (first > 0 && !isValidArrayIndex(keys[first - 1])) first--;
    return keys.slice(first);
};

/** Remembers `ghost` under `key`, forgetting the oldest one when there are too many. */
const cacheGhost = (cache, key, ghost) => {
    if (cache.size >= MAX_CACHED_GHOSTS) cache.delete(cache.keys().next().value);
    cache.set(key, ghost);
};

/**
 * Returns the raw value behind a DXObject proxy. Ghosts become `undefined`
 * (that is what they stand for), unless something was changed through them: then
 * they are the object that was changed. Anything else is returned untouched.
 *
 * @param {any} value
 * @returns {any}
 */
const unwrap = (value) => {
    const raw = rawOf.get(value);
    if (raw === undefined) return value;
    return raw === GHOST || raw === DEEP_GHOST ? undefined : raw;
};

// The plain objects and arrays inside stored values that `unwrapInside` has gone through.
// What is stored in them afterwards, through a proxy, is gone through as well.
const cleaned = new WeakSet();

/**
 * Replaces every proxy inside a plain object or array, at any depth, by the raw object
 * behind it, and every ghost by `undefined`. It is done in place: `value` is what gets
 * stored. The usual `items.filter(…)` or `{ ...user, name }` is one new container full
 * of proxies, and what they wrap is not gone through. Maps, Sets, class instances and
 * anything read-only are left as they are, and so are the named keys of an array.
 *
 * Without this, each `d.items = d.items.filter(…)` would hold on to the previous ones
 * through its proxies, and `structuredClone(toRaw(d))` would throw.
 *
 * @param {Object|any[]} value
 */
const unwrapInside = (value) => {
    const pending = [value];
    while (pending.length > 0) {
        const container = pending.pop();
        someObjectIn(container, (item, key) => {
            const raw = unwrap(item);
            if (raw !== item) {
                Reflect.set(container, key, raw);
            } else if (isPlainObjectOrArray(item) && !cleaned.has(item)) {
                cleaned.add(item);
                pending.push(item);
            }
            return false;
        });
    }
};

/** What is kept in the raw tree when `value` is stored: never a proxy, nor anything with proxies inside. */
const toStore = (value) => {
    const raw = unwrap(value);
    if (raw === value && isPlainObjectOrArray(raw)) unwrapInside(raw);
    return raw;
};

/**
 * Returns the raw object behind a DXObject proxy, e.g. to hand it to
 * `structuredClone`, which cannot clone proxies. Ghosts become `undefined`
 * (or, once something was changed through them, the object that was changed);
 * non-proxy values are returned as they are.
 *
 * @param {any} value
 * @returns {any}
 *
 * @example
 * const copy = structuredClone(toRaw(form));
 */
export function toRaw(value) {
    return unwrap(value);
}

/**
 * Returns true when `value` is a ghost, i.e. a stand-in for a property that
 * does not exist. Ghosts are always truthy, so this is the way to tell "missing"
 * from "present". A ghost kept in a variable stops being one at the first change
 * made through it: from then on it is the object that was changed.
 *
 * @param {any} value
 * @returns {boolean}
 *
 * @example
 * if (isGhost(form.user)) { ... } // user has not been assigned yet
 */
export function isGhost(value) {
    const raw = rawOf.get(value);
    return raw === GHOST || raw === DEEP_GHOST;
}

// ── Tree bookkeeping ──────────────────────────────────────────────────────────
//
// Every real proxy carries a node with its raw object and the place of that object:
// the node of its parent and the key under it. Paths are not baked into proxies: they
// are computed from the node chain when an event is emitted, and each link is checked
// against the raw tree first. That keeps paths right when an array is reordered, or an
// object is moved to another part of the tree, while someone still holds a proxy for it.

/**
 * @typedef {Object} TreeNode
 * @property {Object}        raw
 * @property {TreeNode|null} parent   - Null for the root.
 * @property {string|null}   key      - Null for the root.
 * @property {boolean}       computed - Whether an accessor of the parent gives the object.
 * @property {number}        lost     - The `objectsStored` of the last time it was not found.
 */

/** @returns {TreeNode} */
const createNode = (raw, parent, key, computed) => ({ raw, parent, key, computed, lost: -1 });

// Counts the objects stored through any proxy. An object that was not found in
// its tree can only be back in it after one of those, so until then it is not
// looked for again (see `resolvePath`).
let objectsStored = 0;

// For each tree (by its raw root) in which something was looked for in vain: what holds
// each of its objects, so that the next one that is missing does not take another search
// (see `rehome`). Forgotten as soon as an object is stored. Null when there are none.
let searched = null;
const SEVERAL = {}; // held more than once, or where it takes a search to find it

/** Notes that `value`, when it is an object, was just stored through a proxy. */
const noteStored = (value) => {
    if (!isObject(value)) return;
    objectsStored++;
    searched = null;
};

/** How deep `node` is in its tree, i.e. the length of its path. */
const depthOf = (node) => {
    let depth = 0;
    for (let n = node; n.parent !== null; n = n.parent) depth++;
    return depth;
};

/**
 * Tells whether the object of `node` still is where the node says. What an accessor
 * gives cannot be verified (it may build a new object on every read), so its key is
 * trusted, and the accessor is not run again.
 */
const isInPlace = (node) => {
    if (node.computed) return true;
    const value = node.parent.raw[node.key];
    return value === node.raw || unwrap(value) === node.raw;
};

/** Finds the index of `raw` in `array`, or -1. An element that is a proxy of `raw` is not found. */
const indexOfRaw = (array, raw) =>
    array.length <= MAX_DENSE_LENGTH ? Array.prototype.indexOf.call(array, raw) : -1;

/**
 * Finds the key under which `parentRaw` currently holds `raw`, or null. Accessors are
 * not run, and the named keys of an array are not looked at.
 */
const relocate = (parentRaw, raw) => {
    if (Array.isArray(parentRaw)) {
        const index = indexOfRaw(parentRaw, raw); // much quicker than going through the elements
        if (index !== -1) return String(index);
    }
    let found = null;
    someObjectIn(parentRaw, (value, key) => {
        if (unwrap(value) !== raw) return false;
        found = String(key);
        return true;
    });
    return found;
};

/**
 * Tells whether `raw` can still be in the tree of `root`, given what held each object
 * when the whole tree was last searched. Nothing has been stored since then, so an
 * object that is not where it was has left the tree, unless it was in several places.
 * When it returns true, the tree has to be searched again to find it.
 */
const canBeInTree = (heldBy, root, raw) => {
    for (let child = raw; child !== root;) {
        const parent = heldBy.get(child);
        if (parent === SEVERAL) return true;
        if (parent === undefined || relocate(parent, child) === null) return false;
        child = parent;
    }
    return true;
};

/**
 * Looks in the whole tree for the object of `node` and for the ones it hangs
 * from, up to `stale` (the first that is not where it was), nearest to the root
 * first. The node of the one that is found is pointed to its new place, e.g.
 * after moving it from one list to another. Only plain objects and arrays are
 * searched, and accessors are not run.
 *
 * @param {TreeNode} node
 * @param {TreeNode} stale
 * @returns {boolean} False when none of them is in the tree any more.
 */
const rehome = (node, stale) => {
    // Where one object shows up twice in the chain (a cycle), the node nearest
    // to the caller is the one to follow.
    const wanted = new Map();
    for (let n = node; ; n = n.parent) {
        if (!wanted.has(n.raw)) wanted.set(n.raw, n);
        if (n === stale) break;
    }

    let rootNode = stale;
    while (rootNode.parent !== null) rootNode = rootNode.parent;
    const root = rootNode.raw;

    const foundAt = (moved, parent, key) => {
        moved.parent = parent;
        moved.key = key;
        moved.computed = false;
        return true;
    };

    if (wanted.has(root)) return foundAt(wanted.get(root), null, null);

    const known = searched !== null && searched.get(root);
    if (known && !Array.from(wanted.keys()).some((raw) => canBeInTree(known, root, raw))) return false;

    const heldBy = new WeakMap();
    let level = [rootNode];
    while (level.length > 0) {
        // First ask the arrays of this level: that is much quicker than going through
        // their elements, and most objects are moved from one list to another.
        for (let i = 0; i < level.length; i++) {
            if (!Array.isArray(level[i].raw)) continue;
            for (const entry of wanted) {
                const index = indexOfRaw(level[i].raw, entry[0]);
                if (index !== -1) return foundAt(entry[1], level[i], String(index));
            }
        }

        const nextLevel = [];
        for (let i = 0; i < level.length; i++) {
            const parent = level[i];
            const isArray = Array.isArray(parent.raw);
            const visit = (value, key) => {
                const child = unwrap(value);
                if (child === root || !isObject(child)) return false;
                if (heldBy.has(child)) {
                    heldBy.set(child, SEVERAL);
                    return false;
                }
                // `canBeInTree` could not find it under the named key of an array.
                heldBy.set(child, isArray && typeof key === 'string' ? SEVERAL : parent.raw);

                const moved = wanted.get(child);
                if (moved !== undefined) return foundAt(moved, parent, String(key));
                if (isPlainObjectOrArray(child)) nextLevel.push(createNode(child, parent, String(key), false));
                return false;
            };
            if (someObjectIn(parent.raw, visit)) return true;
            if (isArray && someObjectUnder(parent.raw, namedKeysOf(parent.raw), visit)) return true;
        }
        level = nextLevel;
    }

    if (searched === null) searched = new WeakMap();
    searched.set(root, heldBy);
    return false;
};

/**
 * Computes the current path of `node`, repairing keys and parents that went stale.
 *
 * @param {TreeNode} node
 * @returns {string[]|null} The path, or `null` when the object is no longer
 *   part of the tree (it was removed after the caller obtained its proxy).
 */
const resolvePath = (node) => {
    // It was not found the last time and nothing has been stored since.
    if (node.lost === objectsStored) return null;

    for (let attempt = 0; attempt < 2; attempt++) {
        const path = [];
        let stale = null;
        for (let n = node; n.parent !== null; n = n.parent) {
            if (!isInPlace(n)) {
                const key = relocate(n.parent.raw, n.raw);
                if (key === null) {
                    stale = n;
                    break;
                }
                n.key = key;
            }
            path.push(n.key);
        }
        if (stale === null) return path.reverse();

        // Not under its parent any more: it may be somewhere else in the tree.
        // Once it is found, the path is computed again from its new place.
        if (attempt === 1 || !rehome(node, stale)) break;
    }

    node.lost = objectsStored;
    return null;
};

/** Best-effort path of the keys `rel` below `node`, for error contexts. */
const pathOfRel = (node, rel) => (resolvePath(node) || []).concat(rel);

/**
 * Follows `keys` below `raw` without creating anything.
 *
 * @param {Object}   raw
 * @param {string[]} keys
 * @returns {any} The (unwrapped) value found, or `NOT_FOUND`.
 */
const readBelow = (raw, keys) => {
    let current = raw;
    for (let i = 0; i < keys.length; i++) {
        if (!isObject(current) || !(keys[i] in current)) return NOT_FOUND;
        current = unwrap(current[keys[i]]);
    }
    return current;
};

/** Follows `keys` below `proxy`, so objects come back as proxies. */
const proxyBelow = (proxy, keys) => {
    let current = proxy;
    for (let i = 0; i < keys.length; i++) current = current[keys[i]];
    return current;
};

// Returned by `readGhostKey` for the keys that lead to another ghost.
const NEXT_GHOST = {};

/**
 * What every ghost answers for the keys that do not extend the chain. Any other
 * key gives `NEXT_GHOST`: it leads to another ghost (or to the terminal ghost
 * once `maxDepth` is reached), keeping the chain alive until a write occurs.
 *
 * @param {string|symbol} prop
 * @returns {any}
 */
const readGhostKey = (prop) => {
    // Read-only marker, kept for compatibility. It is not enumerable.
    if (prop === 'isProxy') return true;

    // Coerce to primitive (e.g. template literals, implicit conversions).
    if (
        prop === Symbol.toPrimitive ||
        prop === 'toString' ||
        prop === 'valueOf'
    ) return () => undefined;

    // Provide an empty iterator so `for...of` on a ghost does not throw.
    if (prop === Symbol.iterator) return function* () {};

    // Promise / JSON / framework interop probes and prototype-chain keys:
    // "not a thenable", "no toJSON", "nothing to reach".
    if (
        typeof prop === 'symbol' ||
        isProbeKey(prop) ||
        isDangerousKey(prop)
    ) return undefined;

    return NEXT_GHOST;
};

/**
 * Reads `prop` from `live`, the proxy of the object that a ghost became, or that is
 * at its path by now.
 *
 * @param {Proxy}        live
 * @param {string|symbol} prop
 * @param {boolean}      callable - Whether the ghost is one of those named like a mutator.
 */
const readThrough = (live, prop, callable) => {
    const value = live[prop];
    if (value !== undefined) return value;
    // JSON.stringify and `concat` go by what a proxy was created around, which for a
    // ghost never is an array, and for a callable one is a function.
    const isArray = Array.isArray(live);
    if (prop === 'toJSON' && (isArray || callable)) return () => live;
    if (prop === Symbol.isConcatSpreadable && isArray) return true;
    return undefined;
};

/**
 * Wraps `target` in a recursive observable Proxy with auto-vivification.
 *
 * **Auto-vivification**: accessing any nested path — even one that does not
 * exist — returns a "ghost" Proxy. Assigning a value through it creates all
 * intermediate objects or arrays automatically and then calls `onMutation`.
 * Calling an array mutator (`push`, `unshift`, `splice`) on a ghost creates the
 * array and calls `onMutation` with the same payload a real array would emit.
 *
 * **Safety**: guards against Prototype Pollution (`__proto__`, `constructor`,
 * `prototype`) on reads, writes, deletions and `defineProperty` /
 * `setPrototypeOf` of every object in the tree, unbounded ghost-chain depth, and
 * native-object slot errors. Blocked operations are reported through `onError` and
 * dropped without throwing (see {@link OnErrorCallback}).
 *
 * **What is stored**: the value itself, not a copy, and without proxies. Each one is
 * replaced by its raw object, in place, also inside new objects and arrays.
 *
 * @param {Object}          [target={}] - Plain object or array to observe. It is
 *   not copied: the changes are made in it. Must be a plain object or Array; passing
 *   class instances with private state may produce unexpected behaviour (see
 *   Limitations).
 * @param {DXObjectOptions} [options]   - Configuration (see
 *   {@link DXObjectOptions}).
 * @returns {Proxy} A fully transparent, deeply observable proxy over `target`.
 *
 * @example <caption>Basic scalar assignment</caption>
 * const form = DXObject({}, {
 *   onMutation: (path, value) => console.log(path.join('.'), '=', value),
 * });
 * form.user.address.city = 'Madrid';
 * // → logs: "user.address.city = Madrid"
 * // target is now: { user: { address: { city: 'Madrid' } } }
 *
 * @example <caption>Array auto-vivification</caption>
 * const store = DXObject({}, { onMutation: console.log });
 * store.cart.items.push({ id: 1 });
 * // items[] was created automatically; onMutation receives
 * // path=['cart','items'], payload={ method:'push', args:[{id:1}], result:1 }
 *
 * @example <caption>Custom error handler</caption>
 * const form = DXObject({}, {
 *   onError: (msg, ctx) => Sentry.captureMessage(msg, { extra: ctx }),
 * });
 *
 * @example <caption>Depth cap for untrusted input</caption>
 * const form = DXObject({}, { depth: 5 });
 * // Paths longer than 5 levels are dropped; onError is called instead.
 *
 * @example <caption>Handling missing properties</caption>
 * const form = DXObject({}, {
 *   onUndefined: (path) => path.includes('locked') ? null : undefined,
 * });
 * console.log(form.locked); // logs: null (Ghost prevented)
 * console.log(form.user);   // logs: [Proxy] (truthy, Standard behavior)
 *
 * @limitations
 * 1. **Shared Objects** — If the same object reference is stored under several
 *    paths (`form.a = obj; form.b = obj`), each path gets its own proxy and
 *    reports its own path, so `form.a !== form.b`. Compare raw objects with
 *    `toRaw`.
 * 2. **Inherited Setters** — `Reflect.set` with a Proxy receiver can trigger
 *    setters defined on the prototype chain. DXObject guards the direct key,
 *    but cannot inspect what a custom prototype setter may mutate internally.
 * 3. **Truthiness** — Because `DXObject` returns Ghost Proxies for non-existent
 *    paths, these accesses will always be truthy (`if (form.user)` is always true,
 *    `form.user ?? x` never reaches `x`). Use `isGhost(form.user)`, check
 *    `'user' in form`, or use the `onUndefined` callback to return values for
 *    properties that don't exist.
 * 4. **Prototype keys** — Reading `__proto__`, `constructor` or `prototype`
 *    through the proxy returns `undefined` unless they are own data
 *    properties, so `form.constructor === Object` is false. Strings, numbers,
 *    functions and what hangs from frozen data are handed out as they are, so
 *    `form.name.__proto__` is not guarded: check the keys that come from
 *    untrusted sources.
 * 5. **null / undefined values** — A key that exists with the value `null` or
 *    `undefined` is not auto-vivified (`form.n.x = 1` throws, as in plain JS).
 * 6. **Native objects** — `Map`, `Set` and `Date` mutations are reported as
 *    method calls, but the values stored inside them are not wrapped.
 *    Class instances (and anything with private fields) run their methods and
 *    setters on the raw object, so mutations made inside them are not observed
 *    and missing paths are not created there.
 * 7. **Frozen objects** — Properties that are both non-writable and
 *    non-configurable are returned as raw values (a proxy cannot return
 *    anything else for them), so nested changes below them are not observed.
 * 8. **Cloning** — `structuredClone` cannot clone proxies: use
 *    `structuredClone(toRaw(form))`.
 * 9. **Not reported** — Changes to symbol keys, `Object.defineProperty` and
 *    anything done directly on the raw data.
 */
export function DXObject(target = {}, options) {
    options = options && typeof options === 'object' ? options : {};

    // Re-wrapping a DXObject proxy observes the raw object behind it. A ghost has none
    // yet: it is observed itself, and what is written creates its path.
    target = unwrap(target) || target;

    const extraMutators = Array.isArray(options.arrayMutators)
        ? options.arrayMutators.filter((name) => typeof name === 'string')
        : [];

    // A numeric string is taken for its number. `Number` would also make 0 of `''`, `false` or `[]`.
    const { depth } = options;
    const depthOption = typeof depth === 'number' || (typeof depth === 'string' && depth.trim() !== '')
        ? Number(depth)
        : NaN;
    // Infinity is a number out of the range like any other: it takes the nearest one.
    const maxDepth = Number.isNaN(depthOption)
        ? 10
        : Math.max(1, Math.min(100, Math.floor(depthOption)));

    const skipUnchanged = options.skipUnchanged === true;

    const onUndefined = typeof options.onUndefined === 'function' ? options.onUndefined : null;

    const onMutation = typeof options.onMutation === 'function' ? options.onMutation : null;

    /** @type {OnErrorCallback} */
    const userOnError = typeof options.onError === 'function'
        ? options.onError
        : (message, context) => console.error('[DXObject]', message, context);

    // ── Mutator method tables ─────────────────────────────────────────────────

    const arrayMutators = new Set(DEFAULT_ARRAY_MUTATORS.concat(extraMutators));
    const mapMutators = new Set(MAP_MUTATORS.concat(extraMutators));
    const setMutators = new Set(SET_MUTATORS.concat(extraMutators));
    const dateMutators = new Set(DATE_MUTATORS.concat(extraMutators));
    const objectMutators = new Set(extraMutators);

    /** Method names to intercept for a given raw object. */
    const mutatorsFor = (obj) => {
        if (Array.isArray(obj)) return arrayMutators;
        switch (Object.prototype.toString.call(obj)) {
            case '[object Map]': return mapMutators;
            case '[object Set]': return setMutators;
            case '[object Date]': return dateMutators;
            default: return objectMutators;
        }
    };

    // ── Reporting ─────────────────────────────────────────────────────────────

    /** Reports through `onError`; a throwing handler can never break the caller. */
    const reportError = (message, context) => {
        try {
            userOnError(message, context);
        } catch (err) {
            console.error('[DXObject] onError handler threw', err);
        }
    };

    /** Calls `onMutation`; a throwing callback is reported, never propagated. */
    const fire = (path, payload, parentProxy) => {
        if (!onMutation) return;
        try {
            onMutation(path, payload, parentProxy, target);
        } catch (err) {
            reportError('onMutation threw an unhandled exception', { err, path, payload });
        }
    };

    /**
     * Emits a mutation that happened on a real proxy. The path is resolved from
     * `node` plus an optional last `key`.
     */
    const notify = (node, key, payload, parentProxy) => {
        if (!onMutation) return;
        const path = resolvePath(node);
        if (path === null) {
            reportError(
                'Mutation on an object that is no longer part of the tree — onMutation skipped',
                { key, payload }
            );
            return;
        }
        if (key !== undefined) path.push(key);
        fire(path, payload, parentProxy);
    };

    /** Calls `onUndefined`; a throwing callback is reported and ignored. */
    const callOnUndefined = (path, parentProxy) => {
        try {
            return onUndefined(path, parentProxy, target);
        } catch (err) {
            reportError('onUndefined threw an unhandled exception', { err, path });
            return undefined;
        }
    };

    /** Best-effort path of `key` under `node`, for error contexts. */
    const pathWith = (node, key) => pathOfRel(node, [key]);

    /**
     * Tells whether nothing can be created through the ghost of `key`, which is `length`
     * keys below `base`. A write through it needs room for one key more. A call to a
     * mutator does not: the elements it adds are as deep as the name of the method.
     */
    const isTooDeep = (base, length, key) => {
        const deepest = arrayMutators.has(key) ? maxDepth : maxDepth - 1;
        if (depthOf(base) + length <= deepest) return false;
        // The chain may be out of date if the object was moved: look again once repaired.
        resolvePath(base);
        return depthOf(base) + length > deepest;
    };

    /**
     * Tells whether the remembered ghost of `key` can be handed out again: not if it became
     * an object, nor if it was too deep and its object has been moved up since.
     */
    const isReusable = (ghost, base, length, key) => {
        const mark = rawOf.get(ghost);
        return mark === GHOST || (mark === DEEP_GHOST && isTooDeep(base, length, key));
    };

    // ── Path materialisation ──────────────────────────────────────────────────

    /**
     * Follows `keys` below `raw`, creating intermediate objects or arrays as
     * needed, then assigns `value` at the final key.
     *
     * Safety violations are reported through `onError` and abort the write.
     * Assigning to a frozen or otherwise read-only object throws, so callers
     * must guard it.
     *
     * @param {Object}   raw   - The raw object the path is created in.
     * @param {string[]} keys  - From `raw` to the property to assign (never empty).
     * @param {any}      value - Raw value to assign at the final key.
     * @param {string[]} path  - Full path of that property, for error contexts.
     * @returns {Object|undefined} The direct parent of the assigned key,
     *   or `undefined` if the write was blocked by a safety guard.
     */
    const materialize = (raw, keys, value, path) => {
        let current = raw;

        for (let i = 0; i < keys.length - 1; i++) {
            const key = keys[i];

            if (isDangerousKey(key)) {
                reportError(`Prototype Pollution blocked at intermediate key: "${key}"`, { path, key, value });
                return;
            }

            const nextKey = keys[i + 1];

            // Create the intermediate node if absent or non-object.
            // Use an Array when the next key is a valid array index.
            if (
                !(key in current) ||
                current[key] === null ||
                typeof current[key] !== 'object'
            ) {
                current[key] = isValidArrayIndex(nextKey) ? [] : {};
            }

            current = unwrap(current[key]);
        }

        const finalKey = keys[keys.length - 1];

        if (isDangerousKey(finalKey)) {
            reportError(`Prototype Pollution blocked at final key: "${finalKey}"`, { path, finalKey, value });
            return;
        }

        current[finalKey] = value;
        return current;
    };

    // ── Ghost proxies ─────────────────────────────────────────────────────────

    // Operations that no ghost supports. The first two cannot be dropped silently: when the
    // answer is false, `Object.defineProperty` and `Object.freeze` throw a TypeError.
    const rejectDefine = (path) => {
        reportError('defineProperty is not supported on a ghost: assign the value instead', { path });
        return false;
    };
    const rejectFreeze = (path) => {
        reportError('A ghost cannot be frozen, sealed or made non-extensible', { path });
        return false;
    };
    const dropSetPrototype = (path) => {
        reportError('Changing the prototype is blocked', { path });
        return true;
    };

    /**
     * A self-referential ghost returned when `maxDepth` is reached. Every
     * property read returns the same proxy (no path growth, no allocation).
     * Any write or call attempt calls `onError` and is dropped.
     *
     * It is callable so that `push(...)` at the limit is reported instead of
     * throwing "not a function".
     *
     * @param {TreeNode} base - Node of the real object the ghost chain hangs from.
     * @param {string[]} rel  - Keys from `base` to the ghost (used in messages only).
     * @returns {Proxy}
     */
    const createTerminalGhost = (base, rel) => {
        const describe = () => pathOfRel(base, rel).join('.');

        const terminalProxy = new Proxy(() => {}, {
            get(_t, prop) {
                const value = readGhostKey(prop);
                return value === NEXT_GHOST ? terminalProxy : value;
            },

            set() {
                reportError(
                    `maxDepth (${maxDepth}) exceeded — write blocked`,
                    { path: describe(), maxDepth }
                );
                return true;
            },

            apply() {
                reportError(
                    `maxDepth (${maxDepth}) exceeded — call blocked`,
                    { path: describe(), maxDepth }
                );
                return undefined;
            },

            has()                          { return false; },
            ownKeys()                      { return []; },
            getOwnPropertyDescriptor()     { return undefined; },
            defineProperty()               { return rejectDefine(describe()); },
            preventExtensions()            { return rejectFreeze(describe()); },
            setPrototypeOf()               { return dropSetPrototype(describe()); },
        });

        rawOf.set(terminalProxy, DEEP_GHOST);
        return terminalProxy;
    };

    /**
     * Creates a normal ghost proxy. Reads extend the chain recursively; writes
     * materialise the path and call `onMutation`.
     *
     * A ghost remembers the real object it hangs from (`base`) and the keys
     * below it (`rel`), not an absolute path, so it still writes to the right
     * place if that object was moved in the meantime.
     *
     * Once the path would reach `maxDepth`, returns a terminal ghost instead.
     * A ghost named like an array mutator (`push`, `sort`, …) is callable:
     * calling it creates the array on the parent path.
     *
     * @param {TreeNode} base        - Node of the real object the ghost chain hangs from.
     * @param {Proxy}    baseProxy   - The proxy of that object.
     * @param {string[]} rel         - Keys from `base` to this ghost (never empty).
     * @param {Function} claimParent - Called when this ghost becomes an object: `claim`
     *   of the ghost it was read from or, for the first of a chain, what makes the real
     *   object forget it.
     * @returns {Proxy}
     */
    const makeGhost = (base, baseProxy, rel, claimParent) => {
        const method = rel[rel.length - 1];
        const callable = arrayMutators.has(method);
        if (isTooDeep(base, rel.length, method)) return createTerminalGhost(base, rel);

        // The object this ghost became once something was written through it, and
        // its proxy, which is only looked up if the ghost is used again.
        let becameRaw;
        let became = null;
        const children = new Map();

        // Called once the array mutator `method` has produced `result` on the
        // array living at `arrayPath`.
        const emitMutator = (arrayPath, rawArgs, result, array) => {
            if (!onMutation && result !== array) return result;
            const arrayProxy = proxyBelow(baseProxy, rel.slice(0, -1));
            fire(arrayPath, { method, args: rawArgs, result }, arrayProxy);
            return result === array ? arrayProxy : result;
        };

        /** Best-effort dotted path of this ghost, for error contexts. */
        const describeRel = () => pathOfRel(base, rel).join('.');

        /** The object that is at the path of this ghost by now, or undefined. */
        const objectHere = () => {
            const value = readBelow(base.raw, rel);
            return value !== NOT_FOUND && value !== null && typeof value === 'object' ? value : undefined;
        };

        /**
         * At the first change made through this ghost (an assignment, a deletion
         * or a mutator call), it becomes the object that is at its path, and so do
         * the ghosts it was read from whose object the change has created: `created`
         * is how many of them. From then on a variable that holds one of them is that
         * object wherever it goes, like any other proxy of it, and no longer a
         * stand-in for whatever is at the path. The ghosts whose object was already
         * there stay as they are: for them this is a change further down. `known`
         * is the object of this ghost, when the caller already has it.
         */
        const claim = (known, created) => {
            if (becameRaw === undefined) {
                becameRaw = known !== undefined ? known : objectHere();
                if (becameRaw !== undefined) {
                    rawOf.set(ghost, becameRaw);
                    children.clear();
                }
            }
            // The first of a chain is forgotten by the object it hangs from.
            if (rel.length === 1 || created > 0) claimParent(undefined, created - 1);
        };

        /** How many of the ghosts this one was read from (`keys` are theirs) have no object yet. */
        const missingAbove = (keys) => {
            let found = 0;
            while (found < keys.length) {
                const value = readBelow(base.raw, keys.slice(0, found + 1));
                if (value === NOT_FOUND || value === null || typeof value !== 'object') break;
                found++;
            }
            return keys.length - found;
        };

        /** The proxy of the object this ghost became. */
        const becameProxy = () => {
            if (became === null) {
                // It usually still is where it was created: then this is the proxy
                // that is handed out for it there.
                if (objectHere() === becameRaw) became = proxyBelow(baseProxy, rel);
                // Otherwise it gets a proxy of its own, which finds out where the
                // object is now, if it still is in the tree (see `resolvePath`).
                if (rawOf.get(became) !== becameRaw || became === ghost) {
                    became = createRealProxy(createNode(becameRaw, base, rel[0], false));
                }
            }
            return became;
        };

        /**
         * The proxy of the object this ghost became or, before that, of the one
         * that is at its path by now. Null while there is none.
         */
        const liveProxy = () => {
            if (becameRaw !== undefined) return becameProxy();
            if (resolvePath(base) === null || objectHere() === undefined) return null;
            return proxyBelow(baseProxy, rel);
        };

        const ghost = new Proxy(callable ? () => {} : {}, {
            // A ghost that someone still holds reads, lists and deletes like the
            // object it became or, before that, like the one that is at its path.
            get(_t, prop) {
                if (becameRaw !== undefined) return readThrough(becameProxy(), prop, callable);

                // The path may have been created since this ghost was handed
                // out: then it reads through to the real value.
                const basePath = resolvePath(base);
                let here = NOT_FOUND;
                if (basePath !== null) {
                    here = readBelow(base.raw, rel);
                    if (here !== NOT_FOUND && here !== null && typeof here === 'object') {
                        const value = readThrough(proxyBelow(baseProxy, rel), prop, callable);
                        // Calling a mutator through this ghost changes that object through it
                        // too, if it still is there by the time it is called.
                        if (typeof value === 'function' && typeof prop === 'string' && mutatorsFor(here).has(prop)) {
                            return function () {
                                if (resolvePath(base) !== null && objectHere() === here) claim(here, 0);
                                return value.apply(this, arguments);
                            };
                        }
                        return value;
                    }
                }

                const value = readGhostKey(prop);
                if (value !== NEXT_GHOST) return value;

                // Without an object at this path there is nothing below it to
                // read, unless it holds a function (they can have properties).
                if (typeof here === 'function' && prop in here) return here[prop];
                if (basePath !== null && onUndefined) {
                    const res = callOnUndefined(basePath.concat(rel, [prop]), ghost);
                    if (res !== undefined) return res;
                }

                let child = children.get(prop);
                if (!isReusable(child, base, rel.length + 1, prop)) {
                    child = makeGhost(base, baseProxy, rel.concat([prop]), claim);
                    cacheGhost(children, prop, child);
                }
                return child;
            },

            set(_t, prop, value) {
                // It already is an object: the write goes to it, wherever it is by now.
                if (becameRaw !== undefined) return Reflect.set(becameProxy(), prop, value);

                // Blocked whatever is at this path. It changes nothing, so this still is a ghost.
                if (isDangerousKey(prop)) {
                    reportError(`Prototype Pollution blocked at final key: "${prop}"`, { path: describeRel(), finalKey: prop, value });
                    return true;
                }

                const basePath = resolvePath(base);

                // An object was put at this path since the ghost was handed out: the
                // write is for that object, and from now on so is this ghost.
                const here = basePath === null ? undefined : objectHere();
                if (here !== undefined) {
                    claim(here, 0);
                    return Reflect.set(becameProxy(), prop, value);
                }

                if (typeof prop === 'symbol') {
                    reportError('Symbol keys cannot be auto-vivified', { path: describeRel(), prop });
                    return true;
                }

                if (basePath === null) {
                    reportError(
                        'Write through a ghost whose parent is no longer part of the tree — write dropped',
                        { key: prop, value }
                    );
                    return true;
                }

                // The object it hangs from may have been moved deeper since this ghost was handed out.
                if (basePath.length + rel.length >= maxDepth) {
                    reportError(`maxDepth (${maxDepth}) exceeded — write blocked`, { path: describeRel(), maxDepth });
                    return true;
                }

                const fullPath = basePath.concat(rel, [prop]);
                const raw = toStore(value);
                const created = missingAbove(rel.slice(0, -1));

                let owner;
                try {
                    owner = materialize(base.raw, rel.concat([prop]), raw, fullPath);
                    if (!owner) return true; // blocked: already reported
                } catch (err) {
                    reportError('Could not materialise the path', { err, path: fullPath, value: raw });
                    return true;
                }

                noteStored(raw);
                claim(owner, created);
                if (onMutation) fire(fullPath, raw, becameProxy());
                return true;
            },

            apply(_t, _this, args) {
                const arrayRel = rel.slice(0, -1);
                const basePath = resolvePath(base);
                if (basePath === null) {
                    reportError(
                        `Call to "${method}" through a ghost whose parent is no longer part of the tree — dropped`,
                        { method }
                    );
                    return undefined;
                }

                const arrayPath = basePath.concat(arrayRel);
                if (arrayPath.length === 0) {
                    reportError(`"${method}" cannot be called on the root object: it is not an array`, { method });
                    return undefined;
                }

                const rawArgs = args.map(toStore);
                const existing = readBelow(base.raw, arrayRel);

                // The array appeared after this ghost was handed out: act on it.
                if (existing !== NOT_FOUND && existing !== null && existing !== undefined) {
                    if (!Array.isArray(existing) || typeof existing[method] !== 'function') {
                        reportError(
                            `Cannot call "${method}": "${arrayPath.join('.')}" is not an array`,
                            { method, path: arrayPath }
                        );
                        return undefined;
                    }
                    const live = existing[method].apply(existing, rawArgs);
                    rawArgs.forEach(noteStored);
                    claimParent(undefined, 0);
                    return emitMutator(arrayPath, rawArgs, live, existing);
                }

                // Run the method on a scratch array; if it ends up holding
                // something, that array becomes the real one.
                const scratch = [];
                if (typeof scratch[method] !== 'function') {
                    reportError(`"${method}" is not an Array method`, { method, path: arrayPath });
                    return undefined;
                }
                const result = scratch[method].apply(scratch, rawArgs);
                if (scratch.length === 0) return result; // pop / shift / … on nothing

                // The object it hangs from may have been moved deeper since this ghost was handed out.
                if (basePath.length + rel.length > maxDepth) {
                    reportError(`maxDepth (${maxDepth}) exceeded — call blocked`, { path: describeRel(), maxDepth });
                    return undefined;
                }

                try {
                    const created = missingAbove(arrayRel.slice(0, -1));
                    if (!materialize(base.raw, arrayRel, scratch, arrayPath)) return undefined; // blocked: already reported
                    rawArgs.forEach(noteStored);
                    claimParent(undefined, created);
                } catch (err) {
                    reportError('Could not materialise the path', { err, path: arrayPath, value: scratch });
                    return undefined;
                }
                return emitMutator(arrayPath, rawArgs, result, scratch);
            },

            has(_t, prop) {
                const live = liveProxy();
                return live !== null && prop in live;
            },

            ownKeys() {
                const live = liveProxy();
                return live === null ? [] : Reflect.ownKeys(live);
            },

            getOwnPropertyDescriptor(_t, prop) {
                const live = liveProxy();
                const descriptor = live === null ? undefined : Reflect.getOwnPropertyDescriptor(live, prop);
                // A proxy can only report a non-configurable property when its own target has it.
                if (descriptor) descriptor.configurable = true;
                return descriptor;
            },

            getPrototypeOf(t) {
                const live = liveProxy();
                return Reflect.getPrototypeOf(live === null ? t : live);
            },

            deleteProperty(_t, prop) {
                const live = liveProxy();
                if (live === null) return true;
                // Like a write, it makes this ghost the object it deletes something from.
                if (becameRaw === undefined && hasOwn(live, prop) && !isDangerousKey(prop)) claim(undefined, 0);
                return Reflect.deleteProperty(live, prop);
            },

            defineProperty() { return rejectDefine(describeRel()); },
            preventExtensions() { return rejectFreeze(describeRel()); },
            setPrototypeOf() { return dropSetPrototype(describeRel()); },
        });

        rawOf.set(ghost, GHOST);
        return ghost;
    };

    // ── Real object proxy ─────────────────────────────────────────────────────

    /**
     * Wraps a real (already-existing) object with a full observable Proxy.
     *
     * Proxies are cached per parent and key, not per raw object: the same path
     * yields the same proxy for as long as it holds the same object, while an
     * object reachable from two paths gets one proxy per path and each reports
     * its own.
     *
     * @param {TreeNode} node - The object and its place in the tree.
     * @returns {Proxy}
     */
    const createRealProxy = (node) => {
        const obj = node.raw;
        const plain = isPlainObjectOrArray(obj);
        const isArray = Array.isArray(obj);
        const mutators = mutatorsFor(obj);
        const isMapOrSet = mutators === mapMutators || mutators === setMutators;

        // Both caches are created on first use: most proxies never need one.
        // key → { node, proxy }: proxies of existing child objects.
        let children = null;
        // key → ghost: ghosts of missing properties (stable across reads).
        let ghosts = null;
        // The last key defined in `obj` through the proxy (see `set`).
        let defined;

        /** Drops the cached ghost of `key`, and its proxy unless it is the one of `raw`. */
        const forget = (key, raw) => {
            if (ghosts) ghosts.delete(key);
            const cached = children && children.get(key);
            if (cached && cached.node.raw !== raw) children.delete(key);
        };

        /** The proxy for the child object `raw` stored under `key`. */
        const childProxy = (key, raw) => {
            const cached = children && children.get(key);
            // Its node has another parent if the object was found elsewhere in the meantime.
            if (cached && cached.node.raw === raw && cached.node.parent === node) {
                cached.node.key = key;
                return cached.proxy;
            }
            const childNode = createNode(raw, node, key, isAccessor(obj, key));
            const child = createRealProxy(childNode);
            if (!children) children = new Map();
            children.set(key, { node: childNode, proxy: child });
            return child;
        };

        /** The ghost for the missing property `key`. */
        const ghostFor = (key) => {
            let ghost = ghosts ? ghosts.get(key) : undefined;
            if (!isReusable(ghost, node, 1, key)) {
                ghost = makeGhost(node, proxy, [key], () => { if (ghosts) ghosts.delete(key); });
                if (!ghosts) ghosts = new Map();
                cacheGhost(ghosts, key, ghost);
            }
            return ghost;
        };

        /** Wraps an in-place mutator so it emits one structured event per call. */
        const wrapMutator = (name, fn) => (...args) => {
            const rawArgs = args.map(toStore);
            let result = fn.apply(obj, rawArgs);
            // A Map or a Set that was created with proxies holds those, not what they wrap.
            if (result === false && isMapOrSet && name === 'delete') result = fn.apply(obj, args);

            rawArgs.forEach(noteStored);
            // There is no telling what a method that is not built in has moved.
            if (extraMutators.indexOf(name) !== -1) noteStored(obj);

            // The elements may have moved, except with `push` and `pop`.
            if (children && name === 'pop') children.delete(String(obj.length));
            else if (children && name !== 'push') children.clear();

            notify(node, undefined, { method: name, args: rawArgs, result }, proxy);

            // sort / reverse / Map#set / Set#add return the object itself.
            return result === obj ? proxy : result;
        };

        /**
         * Wraps includes / indexOf / lastIndexOf: look for the raw argument in
         * the raw array first, then (only when searching for an object, the one
         * case where a stored proxy can differ from the raw value) in a copy with
         * every stored proxy unwrapped.
         */
        const wrapIdentitySearch = (fn) => (...args) => {
            const rawArgs = args.map(unwrap);
            let result = fn.apply(obj, rawArgs);
            if ((result === -1 || result === false) && rawArgs[0] !== null && typeof rawArgs[0] === 'object') {
                result = fn.apply(obj.map(unwrap), rawArgs);
            }
            return result;
        };

        /**
         * Wraps `has` / `get` of a Map or a Set: what was stored through a proxy is the
         * raw object, and one that was created with proxies holds those. A class that
         * extends them may take more arguments.
         */
        const wrapLookup = (fn) => (key, ...rest) => fn.call(obj, obj.has(unwrap(key)) ? unwrap(key) : key, ...rest);

        const proxy = new Proxy(obj, {
            get(t, prop, receiver) {
                // A frozen object that has a property with that name gives its own.
                if (prop === 'isProxy' && !isFixed(t, prop)) return true;

                // Native objects and class instances run accessors on the raw
                // target (internal slots / private fields are out of a proxy's reach).
                const self = plain ? receiver : t;

                if (typeof prop === 'symbol') {
                    const symbolValue = Reflect.get(t, prop, self);
                    return typeof symbolValue === 'function' && !plain && !isFixed(t, prop)
                        ? symbolValue.bind(t)
                        : symbolValue;
                }

                // Prototype-chain keys never expose inherited values; only an own
                // data property with that name is plain user data.
                if (isDangerousKey(prop)) {
                    const own = Object.getOwnPropertyDescriptor(t, prop);
                    if (!own || !('value' in own)) return undefined;
                }

                const val = Reflect.get(t, prop, self);

                // Framework internals pass through unmodified.
                if (prop === '__ngContext__') return val;

                if (typeof val === 'function') {
                    if (isFixed(t, prop)) return val;

                    // Intercept in-place mutators to emit a structured payload.
                    if (mutators.has(prop)) return wrapMutator(prop, val);

                    if (isArray && IDENTITY_SEARCH_METHODS.has(prop)) return wrapIdentitySearch(val);

                    if (isMapOrSet && (prop === 'has' || prop === 'get')) return wrapLookup(val);

                    // Native objects (Date, Map, Set, RegExp …) rely on internal
                    // slots that are inaccessible through a Proxy. Bind their
                    // methods to the raw target so slot access does not throw.
                    // For plain objects, return the function unbound so that any
                    // getters or setters it invokes use the Proxy as `this`,
                    // preserving reactivity.
                    return plain ? val : val.bind(t);
                }

                if (Reflect.has(t, prop)) {
                    // A proxy stored in the raw tree is unwrapped; a stored ghost
                    // reads as the `undefined` it stands for, or as the object it became.
                    const raw = unwrap(val);

                    if (raw === null || typeof raw !== 'object') {
                        // What a frozen object holds is handed out as it is, a ghost too.
                        return raw !== val && isFixed(t, prop) ? val : raw;
                    }

                    // Recursively wrap nested objects.
                    return isFixed(t, prop) ? val : childProxy(prop, raw);
                }

                // Missing property from here on. If the wrapped object is itself a proxy, it
                // may still answer for names that it doesn't list: how Vue finds the raw
                // object behind a reactive one, for instance.
                if (val !== undefined) return val;

                if (isProbeKey(prop)) return undefined;

                if (onUndefined) {
                    const path = resolvePath(node);
                    if (path !== null) {
                        const res = callOnUndefined(path.concat([prop]), receiver);
                        if (res !== undefined) return res;
                    }
                }

                // Property does not exist yet — return a stable cached ghost.
                // Caching ensures the same reference is returned on every read,
                // preventing false change-detection cycles in frameworks like Angular.
                return ghostFor(prop);
            },

            set(t, prop, value, receiver) {
                if (typeof prop === 'symbol') return Reflect.set(t, prop, value, receiver);

                // Block prototype-chain poisoning on real objects too.
                if (isDangerousKey(prop)) {
                    reportError(`Prototype Pollution blocked at key: "${prop}"`, { path: pathWith(node, prop), key: prop, value });
                    return true;
                }

                // Store raw values only: a proxy would be wrapped a second time on
                // read (and fire twice), and a ghost stands for `undefined`.
                const raw = toStore(value);

                let unchanged = false;
                if (skipUnchanged) {
                    const descriptor = Object.getOwnPropertyDescriptor(t, prop);
                    unchanged = !!descriptor && 'value' in descriptor && Object.is(unwrap(descriptor.value), raw);
                }

                forget(prop, raw);
                if (isArray && prop === 'length' && children) children.clear();

                // Reflect.set with `receiver` correctly handles inherited
                // setters defined via Object.defineProperty. Setters of native objects
                // and class instances run on the raw target, like their getters.
                defined = undefined;
                const success = Reflect.set(t, prop, raw, !plain && receiver === proxy ? t : receiver);
                if (success) noteStored(raw);

                // A write that lands on another object (e.g. `Object.create(proxy)`)
                // is not a mutation of this tree. One made through a proxy that wraps
                // this one (e.g. `reactive(proxy)`) is: it comes back here to define the key.
                if (success && !unchanged && (receiver === proxy || defined === prop)) {
                    notify(node, prop, raw, proxy);
                }

                return success;
            },

            deleteProperty(t, prop) {
                if (typeof prop === 'symbol') return Reflect.deleteProperty(t, prop);

                if (isDangerousKey(prop)) {
                    reportError(`Prototype Pollution blocked at key: "${prop}"`, { path: pathWith(node, prop), key: prop });
                    return true;
                }

                const existed = hasOwn(t, prop);
                const value = existed ? unwrap(Reflect.get(t, prop)) : undefined;
                const success = Reflect.deleteProperty(t, prop);
                if (success) {
                    forget(prop);
                    if (existed) notify(node, prop, { property: prop, value }, proxy);
                }
                return success;
            },

            // Defining a dangerous key directly would bypass the `set` guard.
            // This is not a mutation hook: `Reflect.set` with this proxy as
            // receiver ends up here too, and `set` already reports those.
            // The one case that cannot be dropped silently is an explicit
            // `configurable: false`: the Proxy invariants forbid pretending such a
            // property was added, so that call fails with a TypeError.
            defineProperty(t, prop, descriptor) {
                if (typeof prop === 'string' && isDangerousKey(prop)) {
                    reportError(`Prototype Pollution blocked at key: "${prop}"`, { path: pathWith(node, prop), key: prop });
                    return descriptor.configurable !== false;
                }
                // Raw values only, as in `set`. Not when the property ends up read-only and
                // non-configurable: a proxy has to keep the very value it was given there.
                if (hasOwn(descriptor, 'value')) {
                    const raw = toStore(descriptor.value);
                    if (raw !== descriptor.value && staysOpen(t, prop, descriptor)) {
                        descriptor = Object.assign({}, descriptor, { value: raw });
                    }
                }
                const success = Reflect.defineProperty(t, prop, descriptor);
                if (success) {
                    noteStored(descriptor.value);
                    defined = prop;
                }
                return success;
            },

            setPrototypeOf() {
                reportError('Changing the prototype is blocked', { path: resolvePath(node) || [] });
                return true;
            },
        });

        rawOf.set(proxy, obj);
        return proxy;
    };

    return createRealProxy(createNode(target, null, null, false));
}
