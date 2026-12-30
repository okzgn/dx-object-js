import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DXObject, isGhost, toRaw } from '../index.js';
import { observe, plain } from './helpers.js';

describe('auto-vivification', () => {
    it('materialises nested objects on assignment and reports the full path', () => {
        const { d, events } = observe();
        d.user.profile.name = 'John';

        assert.deepEqual(plain(d), { user: { profile: { name: 'John' } } });
        assert.equal(events.length, 1);
        assert.equal(events[0].path, 'user.profile.name');
        assert.equal(events[0].payload, 'John');
    });

    it('creates an array when the next key is an index', () => {
        const { d } = observe();
        d.list[0].name = 'first';

        assert.ok(Array.isArray(d.list));
        assert.deepEqual(plain(d), { list: [{ name: 'first' }] });
    });

    it('creates an object when the next key is a number too big to be an index', () => {
        const { d, events } = observe();
        d.log[1767000000000].text = 'a timestamp';
        d.log2[4294967295] = 'the first one that is not an index';

        assert.deepEqual(plain(d), {
            log: { 1767000000000: { text: 'a timestamp' } },
            log2: { 4294967295: 'the first one that is not an index' },
        });
        assert.deepEqual(events.map((e) => e.path), ['log.1767000000000.text', 'log2.4294967295']);

        d.last[4294967294] = 'the last index';
        assert.ok(Array.isArray(d.last));
    });

    it('does not create anything on read alone', () => {
        const { d, events } = observe();
        void d.a.b.c;

        assert.deepEqual(Object.keys(d), []);
        assert.equal(events.length, 0);
    });

    it('passes the root target as the 4th onMutation argument', () => {
        const raw = {};
        const { d, events } = observe(raw);
        d.a.b = 1;

        assert.equal(events[0].root, raw);
    });
});

describe('array mutators on missing paths', () => {
    it('push creates the array (README example)', () => {
        const { d, events } = observe();
        d.cart.items.push({ id: 101 });

        assert.deepEqual(plain(d), { cart: { items: [{ id: 101 }] } });
        assert.equal(events.length, 1);
        assert.equal(events[0].path, 'cart.items');
        assert.deepEqual(events[0].payload, { method: 'push', args: [{ id: 101 }], result: 1 });
        assert.ok(Array.isArray(events[0].parent));
    });

    it('keeps observing the array once it exists', () => {
        const { d, events } = observe();
        d.list.push(1);
        d.list.push(2);

        assert.deepEqual(plain(d), { list: [1, 2] });
        assert.deepEqual(events.map((e) => e.payload.result), [1, 2]);
    });

    it('unshift and splice create the array when they insert something', () => {
        const a = observe();
        a.d.x.unshift('a', 'b');
        assert.deepEqual(plain(a.d), { x: ['a', 'b'] });

        const b = observe();
        b.d.y.splice(0, 0, 'z');
        assert.deepEqual(plain(b.d), { y: ['z'] });
    });

    it('pop, shift and removal-only splice are silent no-ops', () => {
        const { d, events, errors } = observe();

        assert.equal(d.l.pop(), undefined);
        assert.equal(d.l.shift(), undefined);
        d.l.splice(0, 1);

        assert.equal('l' in d, false);
        assert.equal(events.length, 0);
        assert.equal(errors.length, 0);
    });

    it('a ghost named like a mutator still behaves as a normal ghost', () => {
        const { d, events } = observe();
        d.cfg.sort.order = 'asc';

        assert.deepEqual(plain(d), { cfg: { sort: { order: 'asc' } } });
        assert.equal(events[0].path, 'cfg.sort.order');
    });

    it('only mutator-named ghosts are callable', () => {
        const { d } = observe();

        assert.equal(typeof d.nope, 'object');
        assert.equal(typeof d.nope.deeper, 'object');
        assert.equal(typeof d.nope.push, 'function');
    });

    it('reports a mutator called on the root instead of throwing', () => {
        const { d, errors } = observe();

        assert.doesNotThrow(() => d.push(1));
        assert.equal(errors.length, 1);
        assert.deepEqual(Object.keys(d), []);
    });

    it('respects extra arrayMutators names on ghosts', () => {
        const { d, events } = observe({}, { arrayMutators: ['fill'] });
        d.l.push(1, 2);
        d.l.fill(0);

        assert.deepEqual(plain(d), { l: [0, 0] });
        assert.equal(events[1].payload.method, 'fill');
    });
});

describe('depth limit', () => {
    it('blocks writes beyond `depth` and reports through onError without throwing', () => {
        const { d, errors } = observe({}, { depth: 3 });

        d.a.b.c = 1;
        assert.deepEqual(plain(d), { a: { b: { c: 1 } } });

        assert.doesNotThrow(() => { d.x.y.z.w = 1; });
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, /maxDepth/);
        assert.equal('x' in d, false);
    });

    it('a mutator called past the limit reports instead of throwing', () => {
        const { d, errors } = observe({}, { depth: 2 });

        assert.doesNotThrow(() => d.a.b.push(1));
        assert.equal(errors.length, 1);
        assert.equal('a' in d, false);
    });

    it('falls back to the default (10) for null / NaN / non-numeric depth', () => {
        [null, NaN, 'abc', '', ' ', false, true, [], [3], {}, undefined].forEach((depth) => {
            const { d, errors } = observe({}, { depth });
            d.a.b.c.d.e.f.g.h.i.j = 1;
            assert.equal(errors.length, 0, `depth=${String(depth)}`);
            d.z.b.c.d.e.f.g.h.i.j.k = 1;
            assert.equal(errors.length, 1, `depth=${String(depth)}`);
        });
    });

    it('stands for undefined at the limit too', () => {
        const { d, errors } = observe({}, { depth: 2 });
        const deep = d.a.b.c;

        assert.equal(toRaw(deep), undefined);
        assert.equal(isGhost(deep), true);
        d.x = deep;
        d.y = { deep, list: [deep] };
        assert.deepEqual(errors, []);
        assert.deepEqual(toRaw(d), { x: undefined, y: { deep: undefined, list: [undefined] } });
    });

    it('counts from where the object is by now, also when calling a method', () => {
        const { d, errors } = observe({ card: {}, a: { b: {} } }, { depth: 4 });
        const { tags, list } = d.card;
        const { push } = list;
        assert.equal(typeof push, 'function');
        d.a.b.card = d.card; // `a.b.card.list.0` is one level too deep
        delete d.card;

        tags.push(1);
        push(1);
        list.x = 1;

        assert.deepEqual(errors.map((e) => e.message), [
            'maxDepth (4) exceeded — call blocked',
            'maxDepth (4) exceeded — call blocked',
            'maxDepth (4) exceeded — write blocked',
        ]);
        assert.deepEqual(plain(d), { a: { b: { card: {} } } });

        d.one = { card: d.a.b.card }; // `one.card.list.0` fits, and nothing deeper
        delete d.a;
        tags.push(1);
        push(1);
        assert.equal(errors.length, 3);
        d.one.card.deep.x.y = 1;
        assert.equal(errors.length, 4);
        assert.deepEqual(plain(d), { one: { card: { tags: [1], list: [1] } } });
    });

    it('counts a call to a mutator like writing the first element', () => {
        [1, 2, 3, 4].forEach((depth) => {
            const written = observe({ real: {} }, { depth });
            const called = observe({ real: {} }, { depth });
            written.d.items[0] = 1;
            written.d.a.items[0] = 1;
            written.d.a.b.items[0] = 1;
            written.d.real.items[0] = 1;
            called.d.items.push(1);
            called.d.a.items.push(1);
            called.d.a.b.items.push(1);
            called.d.real.items.push(1);

            assert.deepEqual(plain(called.d), plain(written.d), `depth=${depth}`);
            assert.equal(called.errors.length, written.errors.length);
        });
    });

    it('takes a numeric string for its number', () => {
        const { d, errors } = observe({}, { depth: '3' });
        d.a.b.c = 1;
        d.x.b.c.d = 1;

        assert.equal(errors.length, 1);
        assert.deepEqual(plain(d), { a: { b: { c: 1 } } });
    });

    it('counts from where the object is by now, also for a key that was read before it was moved', () => {
        const { d, errors } = observe({ a: { b: { card: {} } }, top: [] }, { depth: 4 });
        const { card } = d.a.b;
        assert.equal(card.x, card.x);
        const tooDeep = card.x;
        d.top.push(card);
        delete d.a;

        card.x.y = 1;

        assert.deepEqual(errors, []);
        assert.deepEqual(plain(d), { top: [{ x: { y: 1 } }] });
        assert.notEqual(card.x, tooDeep);
    });

    it('clamps depth to [1, 100]', () => {
        const low = observe({}, { depth: -5 });
        low.d.a = 1;
        assert.equal(low.errors.length, 0);

        const high = observe({}, { depth: 1000 });
        let node = high.d;
        for (let i = 0; i < 99; i++) node = node['k' + i];
        node.leaf = 1;
        assert.equal(high.errors.length, 0);
    });

    it('takes the nearest depth for a number out of range, also an infinite one', () => {
        // The longest path that can be created.
        const longest = (depth) => {
            for (let length = 110; length >= 1; length--) {
                const { d, errors } = observe({}, { depth });
                let node = d;
                for (let i = 0; i < length - 1; i++) node = node['k' + i];
                node.leaf = 1;
                if (errors.length === 0) return length;
            }
            return 0;
        };

        assert.equal(longest(-5), 1);
        assert.equal(longest(0), 1);
        assert.equal(longest(-Infinity), 1);
        assert.equal(longest(1000), 100);
        assert.equal(longest(Infinity), 100);
        assert.equal(longest('Infinity'), 100);
        assert.equal(longest(2.9), 2);
    });
});

describe('ghost behaviour', () => {
    it('is not serialised or enumerated', () => {
        const { d } = observe();

        assert.equal(JSON.stringify(d.nope), '{}');
        assert.deepEqual(Object.keys(d.nope), []);
        assert.equal('isProxy' in d.nope, false);
        assert.deepEqual({ ...d.nope }, {});
    });

    it('keeps the read-only isProxy marker for compatibility', () => {
        const { d } = observe({ a: {} });

        assert.equal(d.nope.isProxy, true);
        assert.equal(d.a.isProxy, true);
        assert.equal(d.isProxy, true);
    });

    it('returns the same ghost for repeated reads at any depth', () => {
        const { d } = observe();

        assert.equal(d.a, d.a);
        assert.equal(d.a.b, d.a.b);
        assert.equal(d.a.b.c, d.a.b.c);
    });

    it('is cleaned up once the path is materialised', () => {
        const { d } = observe();
        const before = d.a;
        d.a.b = 1;

        assert.notEqual(d.a, before);
        assert.equal(d.a.b, 1);
    });

    it('resolves to the real value if the path is created after the ghost was obtained', () => {
        const { d } = observe();
        const ghost = d.user;
        d.user = { name: 'x', address: { city: 'Madrid' } };

        assert.equal(ghost.name, 'x');
        assert.equal(ghost.address.city, 'Madrid');
        assert.equal(ghost.address, d.user.address);
    });

    it('a stale ghost writes into the real object, not over it', () => {
        const { d, events } = observe();
        const ghost = d.user;
        d.user = { a: 1 };
        events.length = 0;
        ghost.b = 2;

        assert.deepEqual(plain(d), { user: { a: 1, b: 2 } });
        assert.equal(events[0].path, 'user.b');
    });

    it('stringifies to "undefined" and has an empty iterator', () => {
        const { d } = observe();

        assert.equal(`${d.nope}`, 'undefined');
        assert.deepEqual([...d.nope], []);
    });

    it('returns undefined for framework / interop probe keys', () => {
        const { d } = observe({ a: {} });

        ['then', 'toJSON', '$$typeof', 'asymmetricMatch', 'nodeType', '__ngContext__'].forEach((key) => {
            assert.equal(d[key], undefined, `root.${key}`);
            assert.equal(d.nope[key], undefined, `ghost.${key}`);
            assert.equal(d.a[key], undefined, `nested.${key}`);
        });
    });

    it('is not mistaken for a thenable', async () => {
        const { d } = observe();
        assert.equal(await Promise.resolve(d), d);
    });

    it('JSON.stringify of a real proxy ignores missing toJSON', () => {
        const { d } = observe({ a: { b: 1 } });
        assert.equal(JSON.stringify(d), '{"a":{"b":1}}');
    });

    it('reports (does not store) symbol keys written through a ghost', () => {
        const { d, errors } = observe();

        assert.doesNotThrow(() => { d.nope[Symbol('x')] = 1; });
        assert.equal(errors.length, 1);
        assert.deepEqual(Object.keys(d), []);
    });

    it('cannot be redefined or frozen', () => {
        const { d, errors } = observe();

        assert.throws(() => Object.defineProperty(d.nope, 'x', { value: 1 }), TypeError);
        assert.throws(() => Object.freeze(d.nope), TypeError);
        assert.equal(errors.length, 2);
        assert.match(errors[1].message, /frozen/);
        assert.deepEqual(plain(d), {});
    });

    it('cannot be redefined or frozen at the depth limit either', () => {
        const { d, errors } = observe({}, { depth: 1 });

        assert.throws(() => Object.defineProperty(d.a.b, 'x', { value: 1 }), TypeError);
        assert.throws(() => Object.freeze(d.a.b), TypeError);
        assert.equal(errors.length, 2);
        assert.deepEqual(errors[1].context, { path: 'a' });
        assert.deepEqual(plain(d), {});
    });

    it('answers like an empty object at the depth limit, and says no to Reflect', () => {
        const { d, errors } = observe({}, { depth: 1 });
        const limit = d.a.b;

        assert.equal('x' in limit, false);
        assert.deepEqual(Object.keys(limit), []);
        assert.equal(Object.getOwnPropertyDescriptor(limit, 'x'), undefined);
        assert.equal(errors.length, 0);
        assert.equal(Reflect.defineProperty(limit, 'x', { value: 1 }), false);
        assert.equal(Reflect.preventExtensions(limit), false);
        assert.equal(Reflect.preventExtensions(d.nope), false);
        assert.equal(Reflect.setPrototypeOf(limit, null), true);
        assert.equal(errors.length, 4);
        assert.deepEqual(plain(d), {});
    });

    it('reports a change of its prototype and drops it', () => {
        const { d, errors } = observe();
        const user = d.user;
        user.name = 'Ana';

        Object.setPrototypeOf(d.nope, { hack: 1 });
        Object.setPrototypeOf(user, { hack: 1 });
        Object.setPrototypeOf(DXObject({}, { depth: 1, onError: () => errors.push('limit') }).a.b, { hack: 1 });

        assert.equal(errors.length, 3);
        assert.match(errors[0].message, /prototype is blocked/);
        assert.equal(isGhost(d.nope.hack), true);
        assert.equal(Object.getPrototypeOf(d.nope).hack, undefined);
        assert.equal(Object.getPrototypeOf(d.user), Object.prototype);
    });

    it('assigning a ghost stores undefined, like plain JS', () => {
        const { d } = observe();
        d.x = d.missing;

        assert.equal('x' in d, true);
        assert.equal(d.x, undefined);
    });
});

describe('onUndefined', () => {
    it('overrides ghost creation when it returns a value', () => {
        const d = DXObject({}, {
            onUndefined: (path) => (path.indexOf('locked') !== -1 ? null : undefined),
        });

        assert.equal(d.locked, null);
        assert.equal(typeof d.user, 'object');
        assert.equal(d.user.locked, null);
    });

    it('receives path, parent proxy and root', () => {
        const calls = [];
        const raw = { a: {} };
        const d = DXObject(raw, { onUndefined: (path, parent, root) => { calls.push({ path, parent, root }); } });
        void d.a.missing;

        assert.deepEqual(calls[0].path, ['a', 'missing']);
        assert.equal(calls[0].parent, d.a);
        assert.equal(calls[0].root, raw);
    });

    it('a throwing onUndefined is reported and a ghost is used instead', () => {
        const errors = [];
        const d = DXObject({}, {
            onUndefined: () => { throw new Error('boom'); },
            onError: (message) => errors.push(message),
        });

        assert.doesNotThrow(() => { d.a.b = 1; });
        assert.deepEqual(plain(d), { a: { b: 1 } });
        assert.ok(errors.length >= 1);
    });
});
