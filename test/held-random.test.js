// Property test: random sessions move, remove, replace and edit objects, through
// the tree and through variables that hold a proxy or a ghost. After every step:
//   - the proxy serialises like the raw tree, and there are no proxies in the latter;
//   - every event points at the object that changed;
//   - a held proxy still is its object, and reads, lists and serialises like it;
//   - a held ghost stands for `undefined` until something is changed through it,
//     then it is one object for good;
//   - a change through a held variable fires one event when its object is in the
//     tree, and one `onError` report (and no event) when it is not.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DXObject, isGhost, toRaw } from '../index.js';

/** Small deterministic PRNG (mulberry32). */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const isObject = (value) => value !== null && typeof value === 'object';
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const json = (value) => JSON.stringify(value);

function runSession(seed, steps) {
    const random = rng(seed);
    const rnd = (n) => Math.floor(random() * n);
    const raw = { a: { list: [], box: {} }, b: [], c: {} };
    const reached = new Set();
    let counter = 0;
    let step = 0;
    let events = [];
    let errors = [];

    const check = (condition, message, detail) => {
        if (!condition) assert.fail(`seed ${seed}, step ${step}: ${message}` + (detail === undefined ? '' : ' ' + json(detail)));
    };
    const at = (path) => path.reduce((object, key) => (isObject(object) ? object[key] : undefined), raw);

    const d = DXObject(raw, {
        depth: 100,
        onError: (message) => { errors.push(message); },
        onMutation: (path, payload, parent) => {
            events.push({ path, payload, parent });
            const last = path[path.length - 1];
            if (isObject(payload) && 'method' in payload && 'args' in payload) {
                check(isObject(at(path)) && toRaw(parent) === at(path), 'a method event does not lead to the changed object', path);
            } else if (isObject(payload) && 'property' in payload && 'value' in payload && Object.keys(payload).length === 2) {
                const owner = at(path.slice(0, -1));
                check(isObject(owner) && toRaw(parent) === owner && !(last in owner), 'a deletion event has the wrong path', path);
            } else {
                const owner = at(path.slice(0, -1));
                check(isObject(owner) && toRaw(parent) === owner && owner[last] === payload, 'an assignment event has the wrong path', path);
            }
        },
    });

    /** Every object of the tree, with one of the paths that lead to it. */
    const pathsOfTree = () => {
        const paths = new Map([[raw, []]]);
        const queue = [raw];
        for (let i = 0; i < queue.length; i++) {
            const path = paths.get(queue[i]);
            Object.keys(queue[i]).forEach((key) => {
                const value = queue[i][key];
                check(toRaw(value) === value, 'there is a proxy in the raw tree', path.concat([key]));
                if (isObject(value) && !paths.has(value)) {
                    paths.set(value, path.concat([key]));
                    queue.push(value);
                }
            });
        }
        return paths;
    };
    const proxyAt = (path) => path.reduce((proxy, key) => proxy[key], d);
    const contains = (object, wanted) => object === wanted
        || Object.keys(object).some((key) => isObject(object[key]) && contains(object[key], wanted));
    const fresh = () => ({ id: counter++, meta: { n: 0 }, tags: [] });

    // Held variables: `{ proxy, raw }` for a proxy, or for a ghost `{ proxy, base, rel }`
    // (the object it was read from and the keys below it) until it becomes an object.
    const held = [];
    const pathObject = (variable, paths) => (paths.has(variable.base)
        ? variable.rel.reduce((object, key) => (isObject(object) ? object[key] : undefined), variable.base)
        : undefined);

    const expectChange = (inTree, object, key, method, variable) => {
        if (variable) {
            if (!inTree) variable.wasOut = true;
            reached.add(inTree ? (variable.wasOut ? 'back in the tree' : 'in the tree') : 'out of the tree');
        }
        if (inTree) {
            check(errors.length === 0, 'unexpected report', errors);
            check(events.length === 1, 'expected exactly one event', events.map((event) => event.path));
            const event = events[0];
            check(toRaw(event.parent) === object, 'the event is not about the changed object', event.path);
            check(method ? event.payload.method === method : event.path[event.path.length - 1] === key, 'the event has another key', event.path);
        } else {
            check(events.length === 0, 'event for an object that is not in the tree', events.map((event) => event.path));
            check(errors.length === 1 && /no longer part of the tree/.test(errors[0]), 'expected one report', errors);
        }
    };
    const expectDropped = (variable, before) => {
        reached.add('dropped');
        check(isGhost(variable.proxy), 'a dropped change made the ghost an object');
        check(events.length === 0 && errors.length === 1, 'a dropped change must be reported once', [events.length, errors]);
        check(json(raw) === before, 'a dropped change modified the tree');
    };

    for (step = 0; step < steps; step++) {
        events = [];
        errors = [];
        const paths = pathsOfTree();
        const objects = Array.from(paths.keys());
        const pick = (filter) => {
            const candidates = objects.filter(filter);
            return candidates.length ? candidates[rnd(candidates.length)] : null;
        };
        const variable = held.length ? held[rnd(held.length)] : null;
        const wasGhost = variable !== null && isGhost(variable.proxy);
        const before = json(raw);
        const operation = rnd(15);

        if (operation === 0) { // add a new object
            const container = pick(() => true);
            const proxy = proxyAt(paths.get(container));
            if (!Array.isArray(container)) proxy['k' + counter++] = fresh();
            else if (rnd(2)) proxy.push(fresh());
            else proxy.unshift(fresh());
        } else if (operation === 1) { // hold a proxy
            const object = pick((candidate) => candidate !== raw);
            if (object) held.push({ proxy: proxyAt(paths.get(object)), raw: object });
        } else if (operation === 2) { // hold a ghost read from the tree
            const base = pick((candidate) => !Array.isArray(candidate));
            const rel = rnd(2) ? ['g' + counter++] : ['g' + counter++, 'h'];
            held.push({ proxy: rel.reduce((proxy, key) => proxy[key], proxyAt(paths.get(base))), base, rel });
        } else if (operation === 3 && variable) { // hold a ghost read from a held variable
            const key = 'g' + counter++;
            const object = variable.raw || pathObject(variable, paths);
            if (!isObject(object)) held.push({ proxy: variable.proxy[key], base: variable.base, rel: variable.rel.concat([key]) });
            else if (!Array.isArray(object)) held.push({ proxy: variable.proxy[key], base: object, rel: [key] });
        } else if ((operation === 4 || operation === 5) && variable) { // assign through a held variable
            const key = 'v' + rnd(3);
            const value = operation === 4 ? counter++ : fresh();
            const there = wasGhost ? pathObject(variable, paths) : undefined;
            variable.proxy[key] = value;
            if (!wasGhost) {
                check(variable.raw[key] === value, 'an assignment through a held proxy was not applied');
                expectChange(paths.has(variable.raw), variable.raw, key, null, variable);
            } else if (!paths.has(variable.base)) {
                expectDropped(variable, before);
            } else {
                reached.add(isObject(there) ? 'ghost becomes the object at its path' : 'ghost creates its path');
                check(!isGhost(variable.proxy), 'an assignment through a ghost did not make it an object', errors);
                const object = toRaw(variable.proxy);
                check(!isObject(there) || object === there, 'the ghost did not become the object at its path');
                check(pathObject(variable, pathsOfTree()) === object && object[key] === value, 'the assignment went somewhere else');
                expectChange(true, object, key);
            }
        } else if (operation === 6 && variable) { // delete through a held variable
            const key = 'v' + rnd(3);
            const object = wasGhost ? pathObject(variable, paths) : variable.raw;
            const existed = isObject(object) && hasOwn(object, key);
            delete variable.proxy[key];
            if (!isObject(object)) {
                check(events.length === 0 && errors.length === 0 && isGhost(variable.proxy) && json(raw) === before, 'a deletion through an empty ghost did something');
            } else {
                check(!(key in object), 'a deletion through a held variable was not applied');
                check(toRaw(variable.proxy) === (wasGhost && !existed ? undefined : object), 'only the deletion of something makes a ghost the object at its path');
                if (existed) expectChange(wasGhost || paths.has(object), object, key, null, wasGhost ? null : variable);
                else check(events.length === 0 && errors.length === 0, 'deleting a missing key did something');
            }
        } else if (operation === 7 && variable) { // push through a held variable
            const object = wasGhost ? pathObject(variable, paths) : variable.raw;
            const value = counter++;
            if (wasGhost || Array.isArray(object)) {
                variable.proxy.push(value);
                if (!wasGhost) {
                    check(object[object.length - 1] === value, 'a push through a held array was not applied');
                    expectChange(paths.has(object), object, null, 'push', variable);
                } else if (!paths.has(variable.base) || (isObject(object) && !Array.isArray(object))) {
                    expectDropped(variable, before);
                } else {
                    const array = toRaw(variable.proxy);
                    check(Array.isArray(array) && array[array.length - 1] === value, 'a push through a ghost did not make it the array', errors);
                    check(!Array.isArray(object) || array === object, 'a push through a ghost went to another array');
                    expectChange(true, array, null, 'push');
                }
            }
        } else if (operation === 8) { // store an object (held, or from the tree) somewhere else, and maybe remove it from where it was
            const useHeld = variable !== null && rnd(2) === 0;
            const object = useHeld ? variable.raw : pick((candidate) => candidate !== raw);
            const proxy = useHeld ? variable.proxy : (object ? proxyAt(paths.get(object)) : null);
            const container = pick((candidate) => !object || !contains(object, candidate));
            if (proxy && container) {
                const oldPath = object ? paths.get(object) : undefined;
                const target = proxyAt(paths.get(container));
                let key = 'm' + counter++;
                if (Array.isArray(container)) {
                    target.push(proxy);
                    key = container.length - 1;
                } else {
                    target[key] = proxy;
                }
                check(hasOwn(container, key) && container[key] === object, 'storing a held variable stored something else');
                if (oldPath && oldPath.length && rnd(3)) {
                    const parent = at(oldPath.slice(0, -1));
                    const oldKey = oldPath[oldPath.length - 1];
                    if (isObject(parent) && parent[oldKey] === object) {
                        if (Array.isArray(parent)) proxyAt(oldPath.slice(0, -1)).splice(Number(oldKey), 1);
                        else delete proxyAt(oldPath.slice(0, -1))[oldKey];
                    }
                }
            }
        } else if (operation === 9 || operation === 10) { // remove an object from the tree, or replace it
            const object = pick((candidate) => candidate !== raw);
            if (object) {
                const path = paths.get(object);
                const parent = proxyAt(path.slice(0, -1));
                const key = path[path.length - 1];
                if (operation === 10) parent[key] = fresh();
                else if (Array.isArray(at(path.slice(0, -1)))) parent.splice(Number(key), 1);
                else delete parent[key];
            }
        } else if (operation === 11) { // reorder an array
            const array = pick((candidate) => Array.isArray(candidate) && candidate.length > 1);
            if (array) {
                const proxy = proxyAt(paths.get(array));
                if (rnd(2)) proxy.reverse();
                else proxy.unshift(proxy.pop());
            }
        } else if (operation === 12) { // put an object, by another route, where a ghost points
            const ghosts = held.filter((candidate) => isGhost(candidate.proxy) && candidate.rel.length === 1 && paths.has(candidate.base));
            if (ghosts.length) {
                const ghost = ghosts[rnd(ghosts.length)];
                proxyAt(paths.get(ghost.base))[ghost.rel[0]] = rnd(3) ? fresh() : [counter++];
                check(isGhost(ghost.proxy) && toRaw(ghost.proxy) === undefined, 'a ghost stopped being one without a change through it');
            }
        } else if (operation === 13) { // rebuild a list from its own proxies
            const array = pick((candidate) => Array.isArray(candidate) && candidate.length > 0);
            if (array) {
                const path = paths.get(array);
                const kept = array.filter((_, index) => index % 3 !== 1);
                proxyAt(path.slice(0, -1))[path[path.length - 1]] = proxyAt(path).filter((_, index) => index % 3 !== 1);
                check(json(at(path)) === json(kept) && kept.every((item, index) => at(path)[index] === item), 'a rebuilt list has other elements');
                check(events.length === 1 && json(events[0].payload) === json(kept), 'the event of a rebuilt list is wrong');
                reached.add('list rebuilt');
            }
        } else if (operation === 14 && variable) { // store a new object that has a held variable inside
            const object = variable.raw;
            const container = pick((candidate) => !Array.isArray(candidate) && (!object || !contains(object, candidate)));
            if (container) {
                const key = 'n' + counter++;
                proxyAt(paths.get(container))[key] = { inner: variable.proxy, list: [variable.proxy, { deep: variable.proxy }] };
                const stored = container[key];
                check(stored.inner === object && stored.list[0] === object && stored.list[1].deep === object, 'a held variable inside a new object was stored as something else');
                check(isGhost(variable.proxy) === wasGhost, 'storing a ghost made it an object');
            }
        }

        check(json(d) === json(raw), 'the proxy and the raw tree serialise differently');
        const now = pathsOfTree();
        held.forEach((item) => {
            const object = toRaw(item.proxy);
            if (isGhost(item.proxy)) {
                check(object === undefined && item.raw === undefined, 'an object became a ghost again');
                const there = pathObject(item, now);
                check(json(item.proxy) === (isObject(there) ? json(there) : '{}'), 'a ghost does not show what is at its path');
                check(Object.keys(item.proxy).join() === (isObject(there) ? Object.keys(there).join() : ''), 'a ghost lists other keys');
                return;
            }
            check(isObject(object) && (item.raw === undefined || item.raw === object), 'a held variable changed the object it is');
            item.raw = object;
            check(json(item.proxy) === json(object), 'a held variable does not serialise like its object');
            check(Object.keys(item.proxy).join() === Object.keys(object).join(), 'a held variable lists other keys');
            Object.keys(object).forEach((key) => {
                const value = object[key];
                check(key in item.proxy && (isObject(value) ? toRaw(item.proxy[key]) === value : item.proxy[key] === value), 'a held variable reads something else', key);
            });
        });
    }
    return reached;
}

describe('property: held proxies and ghosts across random moves', () => {
    it('keeps every promise in 120 random sessions', () => {
        const reached = new Set();
        for (let seed = 1; seed <= 120; seed++) runSession(seed, 60).forEach((situation) => reached.add(situation));

        // The sessions must have gone through the cases this test exists for.
        assert.deepEqual(Array.from(reached).sort(), [
            'back in the tree', 'dropped', 'ghost becomes the object at its path', 'ghost creates its path', 'in the tree', 'list rebuilt', 'out of the tree',
        ]);
    });
});
