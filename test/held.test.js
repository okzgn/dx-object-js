import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DXObject, isGhost, toRaw } from '../index.js';
import { observe, plain } from './helpers.js';

describe('a ghost held in a variable after writing through it', () => {
    it('reads, lists, serialises and deletes like the object it created', () => {
        const { d, events } = observe();
        const user = d.user;
        user.name = 'Ana';
        user.address.city = 'Madrid';

        assert.equal(JSON.stringify(user), '{"name":"Ana","address":{"city":"Madrid"}}');
        assert.deepEqual(Object.keys(user), ['name', 'address']);
        assert.deepEqual({ ...user }.name, 'Ana');
        assert.equal('name' in user, true);
        assert.equal('other' in user, false);

        assert.equal(delete user.name, true);
        assert.deepEqual(plain(d), { user: { address: { city: 'Madrid' } } });
        assert.equal(events[events.length - 1].path, 'user.name');
    });

    it('works as the array it created', () => {
        const { d } = observe();
        const items = d.cart.items;
        items.push('a', 'b');

        const seen = [];
        items.forEach((item) => seen.push(item));
        assert.deepEqual(seen, ['a', 'b']);
        assert.deepEqual([...items], ['a', 'b']);
        assert.deepEqual(items.map((item) => item + '!'), ['a!', 'b!']);
        assert.equal(items.length, 2);
        assert.equal(JSON.stringify({ items }), '{"items":["a","b"]}');
        assert.equal(items instanceof Array, true);
        items.push('c');
        assert.deepEqual(plain(d), { cart: { items: ['a', 'b', 'c'] } });
    });

    it('is no longer a ghost and can be assigned like the object', () => {
        const { d } = observe();
        const user = d.user;
        const address = user.address;
        const tags = d.tags;
        address.city = 'Madrid';
        tags.push('x');

        assert.equal(isGhost(user), false);
        assert.equal(isGhost(address), false);
        assert.equal(isGhost(tags), false);
        assert.equal(toRaw(address), toRaw(d).user.address);

        d.copy = address;
        d.list = [];
        d.list.push(address, tags);
        assert.deepEqual(plain(d.copy), { city: 'Madrid' });
        assert.deepEqual(plain(d.list), [{ city: 'Madrid' }, ['x']]);
    });

    it('serialises and concatenates like that object, whatever its key is called', () => {
        const { d } = observe();
        const shift = d.shift; // named like a mutator, so it can be called
        const items = d.items;
        shift.start = '09:00';
        items.push('a', 'b');

        assert.equal(JSON.stringify(shift), '{"start":"09:00"}');
        assert.equal(JSON.stringify({ shift, items }), '{"shift":{"start":"09:00"},"items":["a","b"]}');
        assert.equal('toJSON' in shift, false);
        assert.deepEqual(items.concat(['c']), ['a', 'b', 'c']);
        assert.deepEqual(['z'].concat(items), ['z', 'a', 'b']);
    });

    it('survives rebuilding its parent with it inside', () => {
        const { d } = observe();
        const address = d.user.address;
        address.city = 'Madrid';
        d.user = { ...d.user, name: 'Ana', address };

        assert.deepEqual(plain(d), { user: { name: 'Ana', address: { city: 'Madrid' } } });
        assert.equal(address.city, 'Madrid');
    });

    it('still stands for undefined when the path was created without it', () => {
        const { d } = observe();
        const before = d.user;
        d.user = { name: 'Ana' };
        d.user = before; // undo

        assert.equal('user' in d, true);
        assert.equal(d.user, undefined);
    });
});

describe('objects moved to another part of the tree', () => {
    it('a proxy held across the move reports the new path', () => {
        const { d, events, errors } = observe({ todo: [{ n: 1 }, { n: 2, meta: {} }], board: { done: [] } });
        const card = d.todo[1];
        const { meta } = card;
        d.board.done.push(card);
        d.todo.pop();
        events.length = 0;

        meta.by = 'Ana';
        card.n = 3;
        card.tags.push('x');

        assert.deepEqual(events.map((e) => e.path), ['board.done.0.meta.by', 'board.done.0.n', 'board.done.0.tags']);
        assert.deepEqual(errors, []);
        assert.deepEqual(plain(d), { todo: [{ n: 1 }], board: { done: [{ n: 3, meta: { by: 'Ana' }, tags: ['x'] }] } });
    });

    it('follows the elements of a list that is rebuilt from its own proxies', () => {
        const { d, events, errors } = observe({ items: [{ id: 0 }, { id: 1, tags: ['a'] }, { id: 2 }] });
        const one = d.items[1];
        const tags = one.tags;
        const two = d.items[2];

        d.items = d.items.filter((item) => item.id !== 0); // a new array that holds proxies
        one.name = 'one';
        tags.push('b');
        assert.deepEqual(events.slice(1).map((e) => e.path), ['items.0.name', 'items.0.tags']);

        d.items.reverse();
        one.name = 'uno';
        two.name = 'dos';
        assert.deepEqual(events.slice(4).map((e) => e.path), ['items.1.name', 'items.0.name']);

        d.archive = { old: [...d.items] }; // and now below a new object, too
        delete d.items;
        one.name = 'last';
        assert.equal(events[events.length - 1].path, 'archive.old.1.name');
        assert.deepEqual(plain(d), { archive: { old: [{ id: 2, name: 'dos' }, { id: 1, tags: ['a', 'b'], name: 'last' }] } });
        assert.equal(errors.length, 0);
    });

    it('follows a renamed key and cyclic trees, without running accessors', () => {
        const raw = { a: { v: 1 } };
        raw.self = raw;
        Object.defineProperty(raw, 'trap', { enumerable: true, get() { throw new Error('accessor was run'); } });
        const { d, events, errors } = observe(raw);
        const held = d.a;
        const root = d.self;
        d.box = {};
        d.box.b = held;
        delete d.a;
        delete d.self;
        events.length = 0;

        held.v = 2;
        root.w = 3;

        assert.deepEqual(events.map((e) => e.path), ['box.b.v', 'w']);
        assert.deepEqual(errors, []);
    });
});

describe('class instances and long-lived objects', () => {
    it('setters that use private fields work and are reported once', () => {
        class Account { #n = 1; get n() { return this.#n; } set n(value) { this.#n = value * 2; } }
        const { d, events } = observe({ account: new Account() });

        d.account.n = 5;

        assert.equal(d.account.n, 10);
        assert.deepEqual(events.map((e) => [e.path, e.payload]), [['account.n', 5]]);
    });

    it('setters of plain objects still run on the proxy', () => {
        const { d, events } = observe({ first: '', set full(value) { this.first = value; } });

        d.full = 'Ana';

        assert.deepEqual(events.map((e) => e.path), ['first', 'full']);
    });

    it('does not remember every missing key that was ever read', () => {
        const d = DXObject({});
        const first = d.key0;
        assert.equal(d.key0, first);
        for (let i = 1; i <= 5000; i++) d['key' + i];

        assert.notEqual(d.key0, first, 'the oldest ghosts are forgotten');
        assert.equal(d.key5000, d.key5000);
        first.x = 1; // a forgotten ghost still writes to its path
        assert.equal(d.key0.x, 1);
    });
});

describe('a ghost that became an object is that object from then on', () => {
    it('keeps being it when its path is given another object', () => {
        const { d, events, errors } = observe();
        const user = d.user;
        user.name = 'Ana';
        d.user = { name: 'Bob' };
        events.length = 0;

        assert.equal(user.name, 'Ana');
        assert.equal(toRaw(user).name, 'Ana');
        assert.equal(JSON.stringify(user), '{"name":"Ana"}');
        assert.deepEqual(Object.keys(user), ['name']);

        user.name = 'Eva'; // like any proxy of an object that was taken out of the tree
        assert.equal(d.user.name, 'Bob');
        assert.deepEqual(events, []);
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, /no longer part of the tree/);

        d.copy = user;
        assert.deepEqual(plain(d.copy), { name: 'Eva' });
    });

    it('keeps being it when its path is deleted, and does not create it again', () => {
        const { d, errors } = observe();
        const user = d.user;
        user.name = 'Ana';
        delete d.user;

        assert.equal(isGhost(user), false);
        assert.equal(user.name, 'Ana');
        assert.equal('name' in user, true);

        user.name = 'Eva';
        user.address.city = 'Madrid'; // dropped: there is no path to create it at

        assert.equal('user' in d, false);
        assert.deepEqual(plain(user), { name: 'Eva' });
        assert.equal(errors.length, 2);
        assert.equal(errors.every((e) => /no longer part of the tree/.test(e.message)), true);
    });

    it('follows the object it created when that object is moved', () => {
        const { d, events, errors } = observe();
        const draft = d.drafts.a1;
        draft.title = 'Hello';
        d.archive.a1 = draft;
        delete d.drafts.a1;
        events.length = 0;

        draft.archivedAt = 5;
        draft.tags.push('old');

        assert.deepEqual(events.map((e) => e.path), ['archive.a1.archivedAt', 'archive.a1.tags']);
        assert.deepEqual(errors, []);
        assert.deepEqual(plain(d), { drafts: {}, archive: { a1: { title: 'Hello', archivedAt: 5, tags: ['old'] } } });
    });
});

describe('a ghost that was never written through', () => {
    it('reads, lists and serialises whatever object is at its path', () => {
        const { d } = observe();
        const user = d.user;
        d.user = { name: 'Ana' };

        assert.equal(user.name, 'Ana');
        assert.deepEqual(Object.keys(user), ['name']);
        assert.equal(JSON.stringify(user), '{"name":"Ana"}');

        d.user = { name: 'Bob' };
        assert.equal(user.name, 'Bob');

        // As a value it still is the missing property it was read as.
        assert.equal(isGhost(user), true);
        assert.equal(toRaw(user), undefined);
    });

    it('becomes the object at its path on the first write through it', () => {
        const { d, events } = observe({}, { skipUnchanged: true });
        const user = d.user;
        d.user = { name: 'Ana', set full(value) { this.name = value; } };
        events.length = 0;

        user.name = 'Ana'; // unchanged, so skipped like `d.user.name = 'Ana'`
        assert.deepEqual(events, []);
        assert.equal(isGhost(user), false);
        assert.equal(toRaw(user), toRaw(d.user));

        user.full = 'Eva'; // the setter runs on the proxy, as in `d.user.full = 'Eva'`
        assert.deepEqual(events.map((e) => e.path), ['user.name', 'user.full']);

        d.user = { name: 'Bob' };
        assert.equal(user.name, 'Eva', 'it no longer follows the path');
    });

    it('a mutator call or a deletion through it counts as a write too', () => {
        const { d, events } = observe();
        const list = d.list;
        const seen = d.seen;
        const user = d.user;
        const nothing = d.nothing;
        d.list = ['a'];
        d.seen = new Set();
        d.user = { name: 'Ana', draft: true };
        events.length = 0;

        list.push('b');
        seen.add('x');
        delete user.draft;
        delete nothing.at.all; // nothing there: nothing to become

        assert.deepEqual(events.map((e) => e.path), ['list', 'seen', 'user.draft']);
        assert.deepEqual([isGhost(list), isGhost(seen), isGhost(user), isGhost(nothing)], [false, false, false, true]);
        assert.equal(toRaw(list), toRaw(d.list));
        assert.equal(toRaw(seen), toRaw(d.seen));
        assert.equal('nothing' in d, false);

        d.list = [];
        d.user = {};
        assert.deepEqual([...list], ['a', 'b'], 'it no longer follows the path');
        assert.deepEqual(plain(user), { name: 'Ana' });
    });

    it('stays what it was after something that changes nothing', () => {
        const { d, events, errors } = observe();
        const before = d.user;
        d.user = JSON.parse('{ "name": "Ana", "__proto__": {} }'); // an own key, as in data that is not trusted
        events.length = 0;

        before.__proto__ = { admin: true }; // blocked
        delete before.__proto__;            // blocked
        delete before.nickname;             // not there

        assert.equal(errors.length, 2);
        assert.deepEqual(events, []);
        assert.equal(isGhost(before), true);
        d.user = before; // so it still works as an undo
        assert.equal(d.user, undefined);
    });

    it('a method taken from it works on the array that is there by now, and returns its proxy', () => {
        const { d, events } = observe();
        const { items } = d;
        const { sort, push } = items;
        d.items = [2, 3, 1];
        events.length = 0;

        assert.equal(isGhost(items), true);
        assert.equal(sort(), d.items);
        assert.equal(push(4), 4);

        assert.equal(isGhost(items), false);
        assert.equal(toRaw(items), toRaw(d).items);
        assert.deepEqual(events.map((e) => [e.path, e.payload.method, e.parent === d.items]), [['items', 'sort', true], ['items', 'push', true]]);
        assert.deepEqual(plain(d), { items: [1, 2, 3, 4] });
    });

    it('works through the proxies that a class instance holds', () => {
        class Order { constructor(customer) { this.customer = customer; } }
        const { d, events, errors } = observe({ user: { name: 'Ana' } });
        const { customer } = d.order;
        const { address } = customer;
        d.order = new Order(d.user); // it keeps the proxy
        events.length = 0;

        address.city = 'Madrid';
        customer.name = 'Eva';
        assert.deepEqual(events.map((e) => e.path), ['order.customer.address.city', 'order.customer.name']);
        assert.equal(toRaw(customer), toRaw(d).user);

        assert.deepEqual(errors, []);
    });

    it('a change further down does not make it the object, whenever what is below it was read', () => {
        const { d, events } = observe();
        const user = d.user;
        const address = user.address; // read before the object is there
        const tags = user.tags;
        d.user = { name: 'Ana' };
        events.length = 0;

        address.city = 'Madrid';
        tags.push('a');

        assert.deepEqual(plain(d), { user: { name: 'Ana', address: { city: 'Madrid' }, tags: ['a'] } });
        assert.deepEqual(events.map((e) => e.path), ['user.address.city', 'user.tags']);
        // They are the objects that they created. `user` created nothing.
        assert.equal(isGhost(address), false);
        assert.equal(toRaw(address), toRaw(d.user.address));
        assert.equal(isGhost(tags), false);
        assert.equal(toRaw(tags), toRaw(d.user.tags));
        assert.equal(isGhost(user), true);
        assert.equal(toRaw(user), undefined);
        assert.equal(user.address.city, 'Madrid');

        // So the way to undo of the README works whatever was done below.
        if (isGhost(user)) delete d.user; else d.user = user;
        assert.equal('user' in d, false);
    });

    it('becomes its object with the ones that the same change creates, and not the ones above them', () => {
        const { d } = observe();
        const a = d.a;
        const b = a.b;
        const c = b.c;
        const list = b.list;
        d.a = { kept: true };

        c.x = 1;

        assert.deepEqual(plain(d), { a: { kept: true, b: { c: { x: 1 } } } });
        assert.equal(isGhost(c), false);
        assert.equal(isGhost(b), false);
        assert.equal(toRaw(b), toRaw(d.a.b));
        assert.equal(isGhost(a), true);

        // The same with a call like push: it is for the array, not for what holds it.
        list.push(1);
        assert.equal(isGhost(list), false);
        assert.deepEqual(plain(d.a.b), { c: { x: 1 }, list: [1] });
        assert.equal(isGhost(a), true);

        // With nothing at their path, the whole chain is what the change creates.
        const x = d.x;
        const y = x.y;
        const items = y.items;
        items.push('first');
        assert.equal(isGhost(items), false);
        assert.equal(isGhost(y), false);
        assert.equal(isGhost(x), false);
        assert.equal(toRaw(x), toRaw(d.x));
        assert.deepEqual(plain(x), { y: { items: ['first'] } });
    });

    it('can be held by a frozen object at its own path', () => {
        [{}, { onMutation() {} }].forEach((options) => {
            const d = DXObject({}, options);
            const user = d.kept.user;
            user.name = 'Leo';
            d.kept = Object.freeze({ user });

            assert.equal(user.name, 'Leo');
            assert.equal(d.kept.user.name, 'Leo');
            assert.equal(toRaw(d.kept.user), toRaw(user));
        });
    });

    it('is not handed out again once it became an object that is gone', () => {
        const { d, events, errors } = observe({ lines: [] });
        let line = d.lines[0];
        d.lines.push({ text: '' });
        line.text = 'milk';
        d.lines.splice(0, 1);
        events.length = 0;

        line = d.lines[0];
        assert.equal(isGhost(line), true);
        line.text = 'bread';

        assert.deepEqual(events.map((e) => e.path), ['lines.0.text']);
        assert.deepEqual(errors, []);
        assert.deepEqual(plain(d), { lines: [{ text: 'bread' }] });
    });

    it('a method taken from it only counts while its object is still at the path', () => {
        const { d, events, errors } = observe();
        const list = d.list;
        d.list = ['a'];
        const push = list.push;
        d.list = ['z'];
        events.length = 0;

        push('b'); // goes to the array it was read from, which is no longer in the tree

        assert.equal(events.length, 0);
        assert.equal(errors.length, 1);
        assert.equal(isGhost(list), true, 'it did not become the other array');
        assert.deepEqual([...list], ['z']);
        assert.deepEqual(plain(d), { list: ['z'] });
    });
});

describe('objects that are looked for in the whole tree', () => {
    it('finds an object that is kept elsewhere when its parent is removed', () => {
        const { d, events, errors } = observe({ items: [{ details: { n: 1 } }] });
        const details = d.items[0].details;
        d.selected = details;
        d.items.shift();
        events.length = 0;

        details.n = 2;

        assert.deepEqual(events.map((e) => [e.path, e.payload]), [['selected.n', 2]]);
        assert.deepEqual(errors, []);
    });

    it('applies the depth limit to where the object is now', () => {
        const near = observe({ top: [], a: { b: { item: {} } } }, { depth: 4 });
        const item = near.d.a.b.item;
        near.d.top.push(item);
        delete near.d.a;
        item.x.y = 1; // top.0.x.y: four levels

        assert.deepEqual(near.errors, []);
        assert.deepEqual(plain(near.d), { top: [{ x: { y: 1 } }] });

        const far = observe({ card: {}, a: { b: { list: [] } } }, { depth: 4 });
        const card = far.d.card;
        const ghost = card.x; // handed out while the card was one level deep
        far.d.a.b.list.push(card);
        delete far.d.card;
        ghost.y = 1; // a.b.list.0.x.y: six levels

        assert.equal(far.errors.length, 1);
        assert.match(far.errors[0].message, /maxDepth \(4\) exceeded/);
        assert.deepEqual(plain(far.d), { a: { b: { list: [{}] } } });
    });

    it('does not search the tree again until an object is stored', () => {
        let scans = 0;
        const watched = new Proxy({}, { ownKeys(t) { scans++; return Reflect.ownKeys(t); } });
        const { d, events, errors } = observe({ list: [{ n: 0 }], watched });
        const item = d.list[0];
        d.list.pop();
        scans = 0;

        for (let i = 1; i <= 50; i++) item.n = i;
        d.count = 50; // not an object: it cannot bring the item back
        item.n = 51;

        assert.equal(scans, 1);
        assert.equal(errors.length, 51);
        assert.equal(toRaw(item).n, 51, 'the writes themselves still happen');

        d.box.kept = item; // back in the tree
        events.length = 0;
        item.n = 52;

        assert.deepEqual(events.map((e) => [e.path, e.payload]), [['box.kept.n', 52]]);
    });

    it('searches the tree once for all the objects that left it', () => {
        let scans = 0;
        const watched = new Proxy({}, { ownKeys(t) { scans++; return Reflect.ownKeys(t); } });
        const { d, events, errors } = observe({
            list: Array.from({ length: 50 }, (_, n) => ({ n, meta: {} })),
            kept: null,
            deep: { watched },
        });
        const items = [...d.list];
        const metas = items.map((item) => item.meta);
        d.kept = items[7];
        d.list.length = 40; // the last ones at once
        events.length = 0;
        scans = 0;

        for (let n = 40; n < 50; n++) { items[n].n = -1; metas[n].x = 1; }
        assert.equal(errors.length, 20);
        for (let n = 0; n < 40; n++) { // and the rest one by one
            d.list.shift();
            items[n].n = -1;
            metas[n].x = 1;
        }

        assert.equal(errors.length, 20 + 2 * 39);
        assert.deepEqual(events.filter((e) => !e.payload.method).map((e) => e.path), ['kept.n', 'kept.meta.x'], 'the one that is kept elsewhere is found');
        assert.ok(scans <= 2, `the tree was searched ${scans} times`);
    });

    it('finds an object under a named key of an array, and in a sparse one', () => {
        const { d, events, errors } = observe({ a: { n: 1 }, b: { n: 1 }, list: [], ids: {} });
        const { a, b } = d;
        d.list.last = a;
        d.ids = [];
        d.ids[4000000000] = b;
        delete d.a;
        delete d.b;
        events.length = 0;

        a.n = 2;
        b.n = 2;
        delete d.list.last;
        a.n = 3;

        assert.deepEqual(events.map((e) => e.path), ['list.last.n', 'ids.4000000000.n', 'list.last']);
        assert.equal(errors.length, 1);
    });

    it('finds an object that was put back with a method of a missing or a held path', () => {
        const { d, events, errors } = observe({ list: [{ n: 0 }, { n: 0 }] });
        const [one, two] = d.list;
        const { push } = d.held;
        d.held = [];
        d.list = [];
        one.n = 1;
        two.n = 1;
        assert.equal(errors.length, 2);

        d.missing.push(one);
        two.n = 2;
        assert.equal(errors.length, 3);
        push(two);
        events.length = 0;
        one.n = 3;
        two.n = 3;

        assert.deepEqual(events.map((e) => e.path), ['missing.0.n', 'held.0.n']);
        assert.equal(errors.length, 3);
    });

    it('notices what a method that is not built in moved', () => {
        const board = { list: [{ n: 0 }], trash: [], undo() { this.list.push(this.trash.pop()); } };
        const { d, events, errors } = observe(board, { arrayMutators: ['undo'] });
        const card = d.list[0];
        board.trash = Object.assign(Object.create({}), { pop: () => toRaw(card) }); // not a place that is searched
        d.list.pop();
        card.n = 1;
        assert.equal(errors.length, 1);
        d.undo();
        events.length = 0;
        card.n = 2;

        assert.deepEqual(events.map((e) => e.path), ['list.0.n']);
    });

    it('finds it again however it is put back', () => {
        const { d, events, errors } = observe({ list: [{ n: 0 }], other: [], slot: null });
        const item = d.list[0];
        const paths = [];
        const write = () => {
            events.length = 0;
            item.n++;
            paths.push(events.length ? events[0].path : null);
        };

        d.list.pop();
        write();
        d.slot = item;
        write();
        d.slot = null;
        write();
        d.other.push(item);
        write();
        d.other.pop();
        write();
        Object.defineProperty(d, 'fixed', { value: toRaw(item), enumerable: true, configurable: true, writable: true });
        write();

        assert.deepEqual(paths, [null, 'slot.n', null, 'other.0.n', null, 'fixed.n']);
        assert.equal(errors.length, 3);
    });
});
