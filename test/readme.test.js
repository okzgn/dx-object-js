// Every snippet in README.md / the JSDoc of index.js, run as written.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DXObject, isGhost, toRaw } from '../index.js';
import { plain } from './helpers.js';

describe('README examples', () => {
    it('Quick Start', () => {
        const logged = [];
        const data = DXObject({}, {
            onMutation: (path, value) => {
                logged.push(`Path: ${path.join('.')}, Value: ${JSON.stringify(value)}`);
            },
        });

        data.user.profile.name = 'John Doe';
        data.cart.items.push({ id: 101 });

        assert.deepEqual(logged, [
            'Path: user.profile.name, Value: "John Doe"',
            'Path: cart.items, Value: {"method":"push","args":[{"id":101}],"result":1}',
        ]);
    });

    it('Customizing "Not Found" Behavior', () => {
        const config = DXObject({}, {
            onUndefined: (path) => {
                if (path.includes('legacy')) return null;
                return undefined;
            },
        });

        assert.equal(config.legacy, null);
        assert.equal(config.section.legacy, null);
        assert.equal(typeof config.modern, 'object');
    });

    it('Safety & Depth Limits', () => {
        const alerts = [];
        const form = DXObject({}, {
            depth: 5,
            onError: (msg) => { alerts.push(`Security Warning: ${msg}`); },
        });

        form.a.b.c.d.e = 1;
        assert.equal(alerts.length, 0);

        form.a2.b.c.d.e.f = 1;
        assert.equal(alerts.length, 1);
        assert.match(alerts[0], /^Security Warning: maxDepth \(5\) exceeded/);
    });

    it('Property deletion payload', () => {
        const seen = [];
        const form = DXObject({ field: 123 }, { onMutation: (path, payload) => seen.push({ path, payload }) });
        delete form.field;

        assert.deepEqual(seen, [{ path: ['field'], payload: { property: 'field', value: 123 } }]);
    });

    it('Array payloads from the JSDoc', () => {
        const seen = [];
        const form = DXObject({ tags: [], scores: ['a', 'b', 'c'] }, { onMutation: (path, payload) => seen.push(payload) });
        form.tags.push('admin');
        form.scores.splice(1, 2);

        assert.deepEqual(seen, [
            { method: 'push', args: ['admin'], result: 1 },
            { method: 'splice', args: [1, 2], result: ['b', 'c'] },
        ]);
    });

    it('Workaround for truthiness', () => {
        const form = DXObject({ present: 1 });

        assert.equal('present' in form, true);
        assert.equal('user' in form, false);
        assert.equal(Object.keys(form).indexOf('user'), -1);
        assert.equal(Object.prototype.hasOwnProperty.call(form, 'user'), false);
    });

    it('JSDoc: basic scalar assignment', () => {
        const logged = [];
        const form = DXObject({}, { onMutation: (path, value) => logged.push(`${path.join('.')} = ${value}`) });
        form.user.address.city = 'Madrid';

        assert.deepEqual(logged, ['user.address.city = Madrid']);
        assert.deepEqual(plain(form), { user: { address: { city: 'Madrid' } } });
    });

    it('JSDoc: array auto-vivification', () => {
        const calls = [];
        const store = DXObject({}, { onMutation: (...args) => calls.push(args) });
        store.cart.items.push({ id: 1 });

        assert.deepEqual(calls[0][0], ['cart', 'items']);
        assert.deepEqual(calls[0][1], { method: 'push', args: [{ id: 1 }], result: 1 });
    });

    it('JSDoc: handling missing properties', () => {
        const form = DXObject({}, {
            onUndefined: (path) => (path.includes('locked') ? null : undefined),
        });

        assert.equal(form.locked, null);
        assert.ok(form.user);
    });

    it('arrayMutators example (fill / copyWithin)', () => {
        const events = [];
        const d = DXObject({ l: [1, 2, 3, 4] }, {
            arrayMutators: ['fill', 'copyWithin'],
            onMutation: (path, payload) => events.push(payload.method),
        });
        d.l.fill(0, 2);
        d.l.copyWithin(0, 2);

        assert.deepEqual(events, ['fill', 'copyWithin']);
    });

    it('Arrays on missing paths: indexes and numeric ids', () => {
        const store = DXObject({});
        store.lines[0].name = 'Ana';
        store.users = {};
        store.users[1234567].name = 'Ana';

        assert.deepEqual(plain(store), {
            lines: [{ name: 'Ana' }],
            users: { 1234567: { name: 'Ana' } },
        });
    });

    it('Keeping a missing path in a variable', () => {
        const form = DXObject({});
        const address = form.user.address; // nothing there yet
        address.city = 'Madrid';           // creates user.address

        assert.equal(JSON.stringify(address), '{"city":"Madrid"}');
        form.billing = address;            // stores the object
        assert.deepEqual(plain(form), { user: { address: { city: 'Madrid' } }, billing: { city: 'Madrid' } });
        assert.equal(isGhost(address), false);
        assert.equal(toRaw(address), toRaw(form).user.address);
    });

    it('Keeping a missing path in a variable: what still differs from the real object', () => {
        const form = DXObject({}, { depth: 3, onError: () => {} });
        const { items, sort } = form;
        const deep = form.a.b.c;
        items.push([1]);
        form.a.b = { c: { x: 1 } };

        assert.notEqual(items, form.items);
        assert.equal(toRaw(items), toRaw(form.items));
        assert.equal(Array.isArray(items), false);
        assert.deepEqual([[items], [form.items]].flat(2).length, 2);
        assert.equal(typeof sort, 'function');
        assert.throws(() => Object.defineProperty(items, 'x', { value: 1 }), TypeError);
        assert.throws(() => Object.freeze(items), TypeError);
        deep.y = 1;
        assert.equal(isGhost(deep), true);
        assert.deepEqual(plain(form.a), { b: { c: { x: 1 } } });
    });

    it('Keeping a missing path in a variable: undo', () => {
        const form = DXObject({});
        const before = form.user;    // missing
        form.user = { name: 'Ana' };
        assert.equal(before.name, 'Ana');
        assert.equal(isGhost(before), true);
        assert.equal(toRaw(before), undefined);

        form.user = before;          // stores undefined
        assert.equal('user' in form, true);
        assert.equal(form.user, undefined);
        assert.throws(() => { form.user.name = 'Eva'; }, TypeError);

        if (isGhost(before)) delete form.user; // missing again
        else form.user = before;
        assert.equal('user' in form, false);
        form.user.name = 'Eva';
        assert.deepEqual(plain(form), { user: { name: 'Eva' } });
    });

    it('Keeping a missing path in a variable: a change further down', () => {
        const form = DXObject({});
        const user = form.user;
        form.user = { tags: [] };
        user.address.city = 'Madrid';

        assert.equal(isGhost(user), true);
        assert.deepEqual(plain(form), { user: { tags: [], address: { city: 'Madrid' } } });
        user.name = 'Ana';
        assert.equal(isGhost(user), false);
    });

    it('Arrays on missing paths: reading and emptying one', () => {
        const form = DXObject({});

        assert.throws(() => form.items.map((item) => item), TypeError);
        assert.equal(isGhost(form.items.length), true);
        assert.deepEqual([...form.items].map((item) => item), []);
        form.items.length = 0;
        assert.deepEqual(plain(form), { items: { length: 0 } });
        form.items = [];
        form.items.push(1);
        assert.deepEqual(plain(form), { items: [1] });
    });

    it('Limitations: a missing value outside the tree', () => {
        const form = DXObject({ name: 'Ana' });

        assert.equal(JSON.stringify({ name: form.name, notes: form.notes }), '{"name":"Ana","notes":{}}');
        assert.equal(JSON.stringify({ name: form.name, notes: toRaw(form.notes) }), '{"name":"Ana"}');
        assert.equal(JSON.stringify({ notes: toRaw(form).notes }), '{}');
    });

    it('What is stored: a proxy put directly in a nested object stays there', () => {
        const form = DXObject({ items: [{ id: 1 }, { id: 2 }] });
        const groups = { a: [form.items[0]] };
        form.groups = groups;
        assert.doesNotThrow(() => structuredClone(toRaw(form)));

        groups.a.push(form.items[1]);
        form.groups = groups;
        assert.throws(() => structuredClone(toRaw(form)));
        form.groups = { a: form.items.map(toRaw) };
        assert.doesNotThrow(() => structuredClone(toRaw(form)));
    });

    it('onError: a path below a frozen object is dropped and reported', () => {
        const errors = [];
        const form = DXObject({ frozen: Object.freeze({ x: 1 }) }, { onError: (message) => errors.push(message) });

        assert.throws(() => { form.frozen.x = 2; }, TypeError);
        assert.doesNotThrow(() => { form.frozen.a.b = 1; });
        assert.equal(errors.length, 1);
        assert.deepEqual(plain(form), { frozen: { x: 1 } });
    });

    it('depth: a number out of range takes the nearest one', () => {
        const levels = (depth) => {
            const form = DXObject({}, { depth, onError: () => {} });
            let level = 0;
            for (let length = 1; length <= 105; length++) {
                let at = form;
                for (let i = 1; i < length; i++) at = at['k' + length + '_' + i];
                at.end = 1;
                if (Object.keys(toRaw(form)).length > level) level++;
            }
            return level;
        };

        assert.deepEqual([500, 0, '7', 'x'].map(levels), [100, 1, 7, 10]);
    });

    it('Maps, Sets and Dates: with objects of the tree', () => {
        const form = DXObject({ items: [{ id: 1 }, { id: 2 }] });
        form.selected = new Set(form.items.map(toRaw));

        assert.equal(form.selected.has(form.items[0]), true);
        assert.equal(form.selected.has(toRaw(form.items[0])), true);
        assert.equal(form.selected.delete(form.items[0]), true);
        assert.deepEqual(structuredClone(toRaw(form)), { items: [{ id: 1 }, { id: 2 }], selected: new Set([{ id: 2 }]) });
    });

    it('What is stored', () => {
        const events = [];
        const form = DXObject({ items: [{ id: 1 }, { id: 2 }], user: { name: 'Ana', age: 5 } }, {
            onMutation: (path) => events.push(path.join('.')),
        });
        const rest = form.items.filter((item) => item.id !== 1);
        form.items = rest;
        form.user = { ...form.user, name: 'Eva' };
        events.length = 0;

        rest[0].done = true;       // a plain object by now: not reported
        assert.deepEqual(events, []);
        form.items[0].done = true; // reported
        assert.deepEqual(events, ['items.0.done']);
        assert.equal(toRaw(form).items, rest);
        assert.deepEqual(structuredClone(toRaw(form)), { items: [{ id: 2, done: true }], user: { name: 'Eva', age: 5 } });
    });

    it('Limitations: truthiness, dates, private fields and array holes', () => {
        class Money {
            #cents;
            constructor(cents) { this.#cents = cents; }
            equals(other) { return other.#cents === this.#cents; }
        }
        const when = new Date(1700000000123);
        const form = DXObject({
            items: [{ id: 1 }, { id: 2, done: false }],
            when, a: new Money(5), b: new Money(5), list: [, 1], // eslint-disable-line no-sparse-arrays
        });

        assert.deepEqual(form.items.filter((item) => !item.done).map((item) => item.id), [2]);
        assert.equal(new Date(+form.when).getTime(), when.getTime());
        assert.throws(() => form.a.equals(form.b), TypeError);
        assert.equal(form.a.equals(toRaw(form.b)), true);
        assert.equal(JSON.stringify(form.list), '[{},1]');
        assert.equal(JSON.stringify(toRaw(form.list)), '[null,1]');
    });

    it('Shared references and held proxies: observing a part on its own', () => {
        const events = [];
        const form = DXObject({ items: [{ id: 1 }] }, { onMutation: (path) => events.push(`form ${path.join('.')}`) });
        const items = DXObject(form.items, { onMutation: (path) => events.push(`items ${path.join('.')}`) });
        items[0].id = 2;
        form.items[0].id = 3;

        assert.deepEqual(events, ['items 0.id', 'form items.0.id']);
        assert.equal(items[0].id, 3);
    });

    it('Shared references and held proxies: a removed object', () => {
        const errors = [];
        const events = [];
        const form = DXObject({ user: { name: 'Ana' } }, {
            onMutation: (path) => events.push(path.join('.')),
            onError: (message) => errors.push(message),
        });
        const removed = form.user;
        delete form.user;
        events.length = 0;

        removed.name = 'Eva'; // the write still happens
        removed.a.b = 1;      // dropped: there is nowhere to create it

        assert.deepEqual(toRaw(removed), { name: 'Eva' });
        assert.deepEqual(events, []);
        assert.equal(errors.length, 2);
        assert.deepEqual(plain(form), {});
    });
});
