// What the tree lets go of can be garbage collected, although the tree itself is still in use.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { DXObject, toRaw } from '../index.js';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');

/** Tells whether the object of `ref` is collected within a few rounds. */
const isCollected = async (ref) => {
    for (let round = 0; round < 10 && ref.deref() !== undefined; round++) {
        await new Promise((resolve) => setImmediate(resolve));
        gc();
    }
    return ref.deref() === undefined;
};

/** Runs `remove` on a list that has been read whole, and gives what was at `index`. */
const removing = (index, remove) => {
    const d = DXObject({ list: Array.from({ length: 4 }, (_, n) => ({ n, meta: {} })) });
    d.list.forEach((item) => item.meta.missing);
    const ref = new WeakRef(toRaw(d).list[index]);
    remove(d);
    return { d, ref };
};

describe('memory', () => {
    const ways = {
        pop: [3, (d) => { d.list.pop(); }],
        shift: [0, (d) => { d.list.shift(); }],
        splice: [1, (d) => { d.list.splice(1, 1); }],
        length: [3, (d) => { d.list.length = 2; }],
        assignment: [1, (d) => { d.list[1] = null; }],
        delete: [1, (d) => { delete d.list[1]; }],
        'a new list': [1, (d) => { d.list = d.list.filter((item) => item.n !== 1); }],
    };
    Object.keys(ways).forEach((way) => {
        it(`does not keep an object removed with ${way}`, async () => {
            const { d, ref } = removing(...ways[way]);
            assert.equal(await isCollected(ref), true);
            assert.ok(d.list.length > 0);
        });
    });

    it('does not keep the previous versions of a list that is always replaced', async () => {
        const d = DXObject({ list: [{ n: 0 }, { n: 1 }] });
        const refs = [];
        for (let i = 0; i < 20; i++) {
            refs.push(new WeakRef(toRaw(d).list));
            d.list = d.list.map((item) => (item.n === 0 ? { ...item, i } : item));
            void d.list[1].n;
        }
        for (const ref of refs) assert.equal(await isCollected(ref), true);
        assert.deepEqual(toRaw(d), { list: [{ n: 0, i: 19 }, { n: 1 }] });
    });

    it('does not keep an object created through a ghost once it is removed', async () => {
        const d = DXObject({ byId: {} });
        d.byId.a.name = 'Ana';
        d.byId.a.name += '!';
        const ref = new WeakRef(toRaw(d).byId.a);
        delete d.byId.a;

        assert.equal(await isCollected(ref), true);
        assert.deepEqual(toRaw(d), { byId: {} });
    });
});
