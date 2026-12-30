// DXObject together with libraries that mark, wrap or are wrapped by their own proxies.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DXObject, isGhost, toRaw } from '../index.js';
import { observe } from './helpers.js';

/**
 * A reactive system in miniature. Like Vue's, it recognises its own proxies by reading
 * marks with string keys, and only triggers when the write is for the object it wraps.
 */
const createReactivity = () => {
    const proxies = new WeakMap();
    const triggers = [];

    const rawOf = (value) => {
        const raw = value && value.__r_raw;
        return raw ? rawOf(raw) : value;
    };

    const reactive = (target) => {
        if (target === null || typeof target !== 'object') return target;
        if (target.__r_raw) return target; // already one of ours
        if (proxies.has(target)) return proxies.get(target);
        const proxy = new Proxy(target, {
            get(t, key, receiver) {
                if (key === '__r_raw') {
                    const same = Object.getPrototypeOf(t) === Object.getPrototypeOf(receiver);
                    return receiver === proxy || same ? t : undefined;
                }
                return reactive(Reflect.get(t, key, receiver));
            },
            set(t, key, value, receiver) {
                const done = Reflect.set(t, key, rawOf(value), receiver);
                if (t === rawOf(receiver)) triggers.push(key);
                return done;
            },
        });
        proxies.set(target, proxy);
        return proxy;
    };

    return { reactive, rawOf, triggers };
};

describe('names that libraries read to identify a value', () => {
    const marks = ['__v_raw', '__v_isRef', '__esModule', '__ngContext__', '$$typeof', '@@__IMMUTABLE_ITERABLE__@@'];

    it('read as undefined when missing, whatever library they belong to', () => {
        const { d } = observe({ a: {} });
        marks.concat('__made_up_by_the_next_framework').forEach((key) => {
            assert.equal(d[key], undefined, `root.${key}`);
            assert.equal(d.a[key], undefined, `nested.${key}`);
            assert.equal(d.nope[key], undefined, `ghost.${key}`);
        });
    });

    it('do not reach onUndefined', () => {
        const asked = [];
        const d = DXObject({}, { onUndefined: (path) => { asked.push(path.join('.')); } });
        marks.forEach((key) => d[key]);
        assert.deepEqual(asked, []);
    });

    it('are normal properties once they exist', () => {
        const { d, events } = observe({ __meta: { tags: [] } });
        d.__meta.author.name = 'Ana';
        d.__version = 2;
        assert.equal(d.__version, 2);
        assert.deepEqual(events.map((event) => event.path), ['__meta.author.name', '__version']);
    });

    it('leave similar names alone', () => {
        const { d } = observe();
        ['_id', '_meta', '$set', '$ref', '@type', 'a__b'].forEach((key) => assert.ok(isGhost(d[key]), key));
    });
});

describe('a DXObject over an object that is reactive', () => {
    it('reports the change and lets the reactive system see it', () => {
        const { reactive, triggers } = createReactivity();
        const { d, events } = observe(reactive({ user: { city: 'Lima' }, tags: [] }));

        d.user.city = 'Cusco';
        d.address.zip = '08001';
        d.tags.push('new');

        assert.deepEqual(events.map((event) => event.path), ['user.city', 'address.zip', 'tags']);
        assert.deepEqual(triggers, ['city', 'address', 'zip', '0', 'length']);
    });

    it('gives what the wrapped object answers for a name that it does not list', () => {
        const { reactive, rawOf } = createReactivity();
        const source = { a: 1 };
        const { d } = observe(reactive(source));
        assert.equal(rawOf(d), source);
    });
});

describe('a reactive object over a DXObject', () => {
    it('is reactive, and its changes are reported once', () => {
        const { reactive, triggers } = createReactivity();
        const { d, events } = observe({ user: { city: 'Lima' }, tags: [] });
        const state = reactive(d);
        assert.notEqual(state, d);

        state.user.city = 'Cusco';
        state.address.zip = '08001';
        state.name = 'Ana';

        assert.deepEqual(events.map((event) => event.path), ['user.city', 'address.zip', 'name']);
        assert.deepEqual(triggers, ['city', 'zip', 'name']);
        assert.deepEqual(toRaw(d), { user: { city: 'Cusco' }, tags: [], address: { zip: '08001' }, name: 'Ana' });
    });

    it('honours skipUnchanged', () => {
        const { reactive } = createReactivity();
        const events = [];
        const state = reactive(DXObject({ a: 1 }, { skipUnchanged: true, onMutation: (path) => events.push(path[0]) }));
        state.a = 1;
        state.a = 2;
        assert.deepEqual(events, ['a']);
    });

    it('still ignores a write that lands on another object', () => {
        const { d, events } = observe({ a: 1 });
        const child = Object.create(d);
        child.a = 2;
        assert.deepEqual(events, []);
        assert.equal(d.a, 1);
    });
});
