// What is kept in the raw tree: objects, never the proxies or ghosts that stand for them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DXObject, isGhost, toRaw } from '../index.js';
import { observe, plain } from './helpers.js';

/** The paths of the proxies and ghosts inside a raw value. */
function proxiesIn(value, path = [], seen = new Set()) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return [];
    if (toRaw(value) !== value) return [path.join('.')];
    if (seen.has(value)) return [];
    seen.add(value);
    return Object.keys(value).reduce((found, key) => found.concat(proxiesIn(value[key], path.concat([key]), seen)), []);
}

describe('storing new objects and arrays made of proxies', () => {
    it('keeps the raw objects: the tree can be cloned and the payloads are plain', () => {
        const { d, events, errors } = observe({
            items: [{ id: 1, meta: { tags: ['a'] } }, { id: 2, meta: { tags: [] } }, { id: 3, meta: { tags: [] } }],
            user: { name: 'Ana', address: { city: 'Madrid' } },
            orders: [],
        });
        const [, second] = toRaw(d).items;

        d.items = d.items.filter((item) => item.id !== 1);
        d.items = d.items.map((item) => (item.id === 3 ? { ...item, done: true } : item));
        d.user = { ...d.user, name: 'Eva' };
        d.orders.push({ customer: d.user, coupon: d.coupon, lines: [{ item: d.items[0], note: d.items[0].note }] });
        d.orders[0].lines.splice(1, 0, { item: d.items[1] });
        d.draft.order = { copies: [d.orders[0]], nothing: d.nothing.at.all, sort: d.sort };
        d.cart.items.push({ customer: d.user, of: [d.items[1]] });

        assert.deepEqual(proxiesIn(toRaw(d)), []);
        assert.deepEqual(events.reduce((found, event) => found.concat(proxiesIn(event.payload)), []), []);
        assert.equal(toRaw(d).items[0], second, 'the objects themselves are the same');
        assert.equal(toRaw(d).orders[0].customer, toRaw(d).user);
        assert.deepEqual(errors, []);

        const customer = { name: 'Eva', address: { city: 'Madrid' } };
        const items = [{ id: 2, meta: { tags: [] } }, { id: 3, meta: { tags: [] }, done: true }];
        const order = { customer, coupon: undefined, lines: [{ item: items[0], note: undefined }, { item: items[1] }] };
        assert.deepEqual(structuredClone(toRaw(d)), {
            items,
            user: customer,
            orders: [order],
            draft: { order: { copies: [order], nothing: undefined, sort: undefined } },
            cart: { items: [{ customer, of: [items[1]] }] },
        });
    });

    it('is observed again as soon as it is read from the tree', () => {
        const { d, events } = observe({ items: [{ id: 1 }, { id: 2 }] });
        const held = d.items[1];
        const rest = d.items.filter((item) => item.id === 2);
        d.items = rest;
        events.length = 0;

        d.items[0].name = 'two';
        held.name = 'dos';
        rest[0].name = 'raw'; // the array that was stored holds the raw objects now

        assert.deepEqual(events.map((e) => [e.path, e.payload]), [['items.0.name', 'two'], ['items.0.name', 'dos']]);
        assert.equal(rest, toRaw(d).items);
        assert.equal(d.items[0].name, 'raw');
    });

    it('copes with cycles, holes and objects that are used several times', () => {
        const { d } = observe({ user: { name: 'Ana' } });
        const node = { owner: d.user, children: [, { owner: d.user }] }; // eslint-disable-line no-sparse-arrays
        node.self = node;
        node.children[1].parent = node;
        node.again = node.children;
        d.tree = node;

        assert.deepEqual(proxiesIn(toRaw(d)), []);
        assert.equal(d.tree.children[1].parent.self.owner.name, 'Ana');
        assert.equal(0 in toRaw(d).tree.children, false, 'a hole still is one');
    });

    it('goes through a sparse array by its keys', () => {
        const { d } = observe({ user: { name: 'Ana' } });
        const seen = [];
        seen[4000000000] = { by: d.user }; // going through the indexes would take a minute
        const start = Date.now();
        d.seen = seen;

        assert.deepEqual(proxiesIn(toRaw(d)), []);
        assert.ok(Date.now() - start < 5000);
    });

    it('does not run accessors, nor touch what is read-only', () => {
        const { d, errors } = observe({ user: { name: 'Ana' } });
        const frozen = Object.freeze([d.user]);
        const value = { frozen, list: [d.user], get total() { throw new Error('accessor was run'); } };
        d.value = value;

        assert.equal(frozen[0].isProxy, true);
        assert.equal(toRaw(d).value.list[0], toRaw(d).user);
        assert.equal(d.value.frozen[0].name, 'Ana');
        assert.deepEqual(errors, []);
    });

    it('leaves Maps, Sets and class instances as they are', () => {
        class Order { constructor(customer) { this.customer = customer; } }
        const { d } = observe({ user: { name: 'Ana' } });
        const { user } = d;
        d.kept = { map: new Map([['u', user]]), set: new Set([user]), order: new Order(user) };

        assert.equal(toRaw(d).kept.map.get('u'), user);
        assert.equal(toRaw(d).kept.set.has(user), true);
        assert.equal(toRaw(d).kept.order.customer, user);
        assert.equal(d.kept.order.customer.name, 'Ana');
    });

    it('Object.defineProperty stores what a proxy or a ghost stands for', () => {
        const { d, errors } = observe({ user: { name: 'Ana' } });
        const open = (value) => ({ value, enumerable: true, writable: true, configurable: true });
        Object.defineProperty(d, 'owner', open(d.user));
        Object.defineProperty(d, 'none', open(d.missing));
        Object.defineProperty(d, 'team', open([d.user, d.missing]));
        Object.defineProperties(d.user, { self: open(d.user), boss: { value: d.user, writable: true } });

        const raw = toRaw(d);
        assert.equal(raw.owner, raw.user);
        assert.equal('none' in raw, true);
        assert.equal(raw.none, undefined);
        assert.equal(raw.team[0], raw.user);
        assert.equal(raw.team[1], undefined);
        assert.equal(raw.user.self, raw.user);
        assert.equal(raw.user.boss, raw.user);
        assert.deepEqual(proxiesIn({ owner: raw.owner, none: raw.none, team: raw.team }), []);
        assert.equal(d.owner.name, 'Ana');
        assert.deepEqual(errors, []);
    });

    it('a property defined as read-only and non-configurable keeps the value that it is given', () => {
        const { d } = observe({ user: { name: 'Ana' } });

        // Anything else would make Object.defineProperty throw: a proxy can't pretend there.
        assert.doesNotThrow(() => Object.defineProperty(d, 'fixed', { value: d.user, enumerable: true }));
        assert.equal(d.fixed.name, 'Ana');
        assert.equal(JSON.stringify(d), '{"user":{"name":"Ana"},"fixed":{"name":"Ana"}}');
    });
});

describe('a target that already has proxies inside', () => {
    it('is used as it is, and each object is found and reported where it is', () => {
        const { d: source } = observe({ a: { n: 1 }, b: { n: 2 } });
        const { a, b } = source;
        const { d, events, errors } = observe({ first: a, list: [b, a] });
        const held = d.list[1];

        assert.equal(toRaw(d).list[1], a);
        [a, toRaw(a), held].forEach((item) => {
            assert.equal(d.list.indexOf(item), 1);
            assert.equal(d.list.includes(item), true);
        });
        assert.equal(d.list.indexOf({ n: 1 }), -1);

        d.list.reverse();
        events.length = 0;
        held.n = 3;
        assert.deepEqual(events.map((e) => e.path), ['list.0.n']);
        assert.deepEqual(errors, []);
        assert.equal(a.n, 3);
    });
});

describe('looking for objects in a Map or a Set', () => {
    it('finds what was stored through the proxy', () => {
        const { d, events } = observe({ items: [{ id: 1 }, { id: 2 }], selected: new Set(), notes: new Map() });
        const [one, two] = d.items;
        d.selected.add(one);
        d.notes.set(one, 'first');

        [one, toRaw(one), d.items[0]].forEach((item) => {
            assert.equal(d.selected.has(item), true);
            assert.equal(d.notes.has(item), true);
            assert.equal(d.notes.get(item), 'first');
        });
        assert.equal(d.selected.has(two), false);
        assert.equal(d.notes.get(two), undefined);

        events.length = 0;
        assert.equal(d.selected.delete(one), true);
        assert.equal(d.notes.delete(one), true);
        assert.equal(d.notes.delete(one), false);
        assert.deepEqual([toRaw(d).selected.size, toRaw(d).notes.size], [0, 0]);
        assert.deepEqual(events.map((e) => [e.path, e.payload.args[0], e.payload.result]), [
            ['selected', toRaw(one), true], ['notes', toRaw(one), true], ['notes', toRaw(one), false],
        ]);
    });

    it('finds the proxies that were already in it', () => {
        const { d } = observe({ items: [{ id: 1 }] });
        const one = d.items[0];
        d.selected = new Set([one]);
        d.notes = new Map([[one, 'first']]);

        assert.equal(d.selected.has(one), true);
        assert.equal(d.notes.get(one), 'first');
        assert.equal(d.selected.delete(one), true);
        assert.equal(d.notes.delete(one), true);
        assert.deepEqual([d.selected.size, d.notes.size], [0, 0]);
    });
});

describe('observing part of a tree on its own', () => {
    it('a variable that became an object is observed like that object', () => {
        const { d } = observe();
        const items = d.items;
        items.push({ id: 1 });
        const seen = [];
        const view = DXObject(items, { onMutation: (path, payload) => seen.push([path.join('.'), payload.method]) });

        view.push({ id: 2 });
        view[0].id = 5;

        assert.equal(toRaw(view), toRaw(d).items);
        assert.equal(Array.isArray(view), true);
        assert.deepEqual(seen, [['', 'push'], ['0.id', undefined]]);
        assert.deepEqual(plain(d), { items: [{ id: 5 }, { id: 2 }] });
    });

    it('a ghost creates its path in the tree it was read from', () => {
        const { d, events } = observe();
        const view = DXObject(d.settings);
        view.theme = 'dark';

        assert.equal(isGhost(d.settings), false);
        assert.deepEqual(events.map((e) => e.path), ['settings.theme']);
        assert.deepEqual(plain(d), { settings: { theme: 'dark' } });
    });
});
