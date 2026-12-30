# DX Object

A lightweight, zero-dependency library that creates a deeply observable Proxy with **safe auto-vivification**. It allows you to access any nested path—even if it doesn't exist—by returning a "Smart Ghost Proxy." As soon as you assign a value to that path, the full object tree is materialized, and the mutation is reported. Features comprehensive mutation, deletion, and undefined-access tracking via configurable callbacks (`onMutation`, `onUndefined`, `onError`).

## 💡 Key Features
*   **Safe Auto-vivification:** Access nested properties without checking for existence (`form.user.address.street = '...'` works even if `user` is undefined), and call `push` / `unshift` / `splice` on arrays that do not exist yet (`cart.items.push(item)`).
*   **Deep Observation:** Tracks mutations via a centralized `onMutation` callback, with the right path even after arrays are reordered.
*   **Security First:** Hardened against Prototype Pollution (`__proto__`, `constructor`, `prototype`) on reads, writes, deletions, `defineProperty` and `setPrototypeOf` of every object in the tree.
*   **Depth Control:** Configurable `depth` to prevent runaway paths from untrusted data.
*   **Array, Map, Set and Date Awareness:** Observes mutator methods (`push`, `splice`, `Map#set`, `Set#add`, `Date#setTime`, …) with structured payloads.
*   **Typed:** Ships TypeScript definitions that understand auto-vivification.

---

## 🚀 Installation

```bash
npm install dx-object-js
```

ESM only (`import`). Node.js 16 or newer, or any modern browser.

---

## ⚡ Quick Start

```javascript
import { DXObject } from 'dx-object-js';

const data = DXObject({}, {
  onMutation: (path, value) => {
    console.log(`Path: ${path.join('.')}, Value:`, value);
  }
});

// Auto-vivification: Accessing non-existent paths creates a "Smart Ghost Proxy"
// Setting a value materializes the path.
data.user.profile.name = 'John Doe';
// Output: Path: user.profile.name, Value: John Doe

// Array mutations are tracked, even on arrays that do not exist yet
data.cart.items.push({ id: 101 });
// Output: Path: cart.items, Value: { method: 'push', args: [{id: 101}], result: 1 }
```

---

## 📖 API Reference

### `DXObject(target, options)`

Creates a new observable proxy.

| Parameter | Type | Description |
| :--- | :--- | :--- |
| `target` | `Object` | (Optional) The initial object/array to observe. Defaults to `{}`. It is not copied: the changes are made in it. |
| `options` | `Object` | (Optional) Configuration options. |

#### `DXObjectOptions`

| Option | Type | Description |
| :--- | :--- | :--- |
| `onMutation` | `Function` | Callback for every successful mutation. |
| `onUndefined` | `Function` | Interceptor for non-existent properties. Return a value to override Smart Ghost Proxy creation. |
| `onError` | `Function` | Callback for blocked operations (Prototype Pollution, depth overflow) and for callbacks that throw. Defaults to `console.error`. |
| `arrayMutators` | `string[]` | Additional method names to intercept (e.g., `['fill', 'copyWithin']`). |
| `depth` | `number` | Maximum length of any path created through ghosts, counted from the root: from 1 to 100 (a number out of that range takes the nearest one). `items.push(x)` counts like `items[0] = x`. A numeric string counts as its number; anything else falls back to `10`. |
| `skipUnchanged` | `boolean` | Skip `onMutation` when an assignment stores a value that is `Object.is`-equal to the one already under an existing key. Default: `false`. |

### `toRaw(value)`

Returns the plain object behind a proxy. Use it wherever a proxy is not accepted, e.g. `structuredClone(toRaw(form))`. A ghost becomes `undefined`, unless you have changed something through it ([see below](#keeping-a-missing-path-in-a-variable)); anything else is returned as it is.

### `isGhost(value)`

Returns `true` when `value` is a ghost (a stand-in for a property that does not exist). Ghosts are always truthy, so this is the way to tell "missing" from "present":

```javascript
if (isGhost(form.user)) { /* user has not been assigned yet */ }
```

### Keeping a missing path in a variable

You can hold a ghost and build the object through it. From the first change you make through it, the variable **is** the object it created: it can be read, listed, iterated, serialised, assigned and passed to `toRaw`, and `isGhost` returns `false`.

```javascript
const address = form.user.address; // nothing there yet
address.city = 'Madrid';           // creates user.address

JSON.stringify(address);           // '{"city":"Madrid"}'
form.billing = address;            // stores the object
```

From then on it behaves like any other proxy you hold (see [Shared references and held proxies](#shared-references-and-held-proxies)): it follows the object if it is moved, and if the object is replaced or removed, the variable keeps the old one and does not create the path again.

Until you change something through it, the variable only stands for its path. If an object is put there by other means, reading, listing or serialising the variable shows that object, and the first change made through the variable (an assignment to one of its keys, a `delete` of something it has or a call like `push`) makes it that object. If what was put there is not an object (a text, a number, `null`), that change replaces it: a ghost that you hold creates its path whatever it finds there. A change further down (`user.address.city = 'Madrid'`) is stored in that object, but it doesn't count as the first one: it only makes the variable an object when it is the change that creates that object. As a value, though, it still is the missing property you read: `isGhost` returns `true`, `toRaw` returns `undefined` and assigning it stores `undefined`. The key is then there, with that value, so its path isn't created again (`form.user.name = 'Eva'` throws). To undo a change, delete what was missing:

```javascript
const before = form.user;    // missing
form.user = { name: 'Ana' };

if (isGhost(before)) delete form.user; // missing again
else form.user = before;
```

A variable like this still differs from the real object in a few things. Read it again from the tree (`form.items`) where they matter:

- `variable === form.items` is `false`, because it is another proxy of the same object. Compare with `toRaw`.
- `Array.isArray(variable)` is `false` for an array created this way, so `flat()` does not flatten it.
- `typeof variable` is `'function'` when its key is named like a mutator (`form.sort`).
- `Object.defineProperty` and `Object.freeze` on it throw a `TypeError`.
- One that was read at the [depth limit](#safety--depth-limits) always stays a ghost.

---

## Callbacks

### `onMutation(path, payload, parentProxy, root)`
Invoked after every successful mutation, when the new value is already in the tree; the previous one is only given for deletions. If it throws, the error goes to `onError` and the mutation is not affected (it has already been applied).

- **`path`**: `string[]` - One string per level (e.g., `['user', 'settings', 'theme']`). For mutator methods it is the path of the array / Map / Set / Date itself.
- **`payload`**: The new value, a `MethodMutationPayload` or a `PropertyDeletionPayload`. Proxies are unwrapped: you always receive plain objects.
- **`parentProxy`**: The proxy of the object that was mutated: the parent of the key for assignments and deletions, the array / Map / Set / Date itself for mutator methods.
- **`root`**: The original raw target object.

#### Mutation Payloads

**Method Mutation Payload**
If a mutator method like `push` or `splice` is called:
```javascript
{
  method: 'push',
  args: ['new-item'],
  result: 1
}
```
Built-in mutators: `push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse` (arrays); `set`, `delete`, `clear` (`Map`); `add`, `delete`, `clear` (`Set`); the `set*` methods of `Date`. Anything else can be added with `arrayMutators`. Calls are always reported, also the ones that change nothing (`pop()` on an empty array). What `pop`, `shift` and `splice` return are the plain objects, because they are not in the tree any more.

**Property Deletion Payload**
If `delete` is called on a property that exists:
```javascript
{
  property: 'fieldName',
  value: 'originalValue'
}
```

### `onUndefined(path, parentProxy, root)`
Invoked every time a property that does not exist is read in an object of the tree. Return a value to use instead of a ghost, or `undefined` to get the ghost.

### `onError(message, context)`
Invoked when DXObject blocks an operation or one of your callbacks throws. **Blocked operations do not throw**: they are reported here and dropped. The exceptions are the ones that JavaScript forces to fail with a `TypeError`, after being reported:

- `Object.defineProperty` with an explicit `configurable: false` on `__proto__` / `constructor` / `prototype`. Nothing is defined.
- `Object.defineProperty`, `Object.freeze`, `Object.seal` and `Object.preventExtensions` on a ghost.

Writing to a frozen object or to a read-only property is not blocked by DXObject: it throws a `TypeError`, as in any ES module. Creating a path below a frozen object (`form.frozen.a.b = 1`) is dropped and reported.

---

## 📖 Advanced Usage

### Customizing "Not Found" Behavior
Use `onUndefined` to prevent the creation of a Smart Ghost Proxy for specific paths or return custom default values.

```javascript
const config = DXObject({}, {
  onUndefined: (path) => {
    // Return null instead of a Proxy for properties containing 'legacy'
    if (path.includes('legacy')) return null;
    return undefined; // Let the library create the Smart Ghost Proxy
  }
});
```

### Safety & Depth Limits
To prevent runaway paths (e.g., key paths that come from untrusted input), `DXObject` limits how deep a path can be created key by key. Writes that would go deeper are dropped and reported through `onError`. A value you assign is stored whole, however deep it is.

```javascript
const form = DXObject({}, {
  depth: 5,
  onError: (msg, ctx) => {
    alert(`Security Warning: ${msg}`);
  }
});
```

Prototype-chain keys are blocked on every object of the tree: reading `__proto__`, `constructor` or `prototype` returns `undefined` (unless it is an own data property of your object), and writing, deleting or defining them is dropped and reported.

What is not an object of the tree is handed out as it is: strings, numbers, functions (inherited methods like `toString` too) and what hangs from frozen data. `form.name.__proto__` is the real `String.prototype`, so when the *keys* come from an untrusted source, reject those three names before using them.

### Arrays on missing paths
A mutator called on a path that does not exist creates the array when it ends up holding something, and fires the same event a real array would:

```javascript
store.cart.items.push({ id: 1 });   // creates cart.items, onMutation(['cart', 'items'], { method: 'push', ... })
store.cart.tags.pop();              // nothing to remove: no array is created, no event
```

Call them directly: `form.items.push.apply(form.items, list)` throws on a missing path (`form.items.push(...list)` works). And `sort()` and `reverse()` have no array to return there, so they give an empty one that is not stored: `form.items.sort().push(x)` stores nothing while `items` is missing.

The other methods aren't there until the array is: `form.items.map(…)` throws a `TypeError`, and `form.items.length` is one more ghost. TypeScript doesn't warn about it, because it takes the array as present. Start with `items: []`, or spread it (`[...form.items].map(…)`), which gives an empty array. To empty an array that may be missing, assign `[]`: `form.items.length = 0` would create the object `{ length: 0 }`.

A key that is named like a mutator (`sort`, `reverse`, …) still works as a normal ghost: `config.sort.order = 'asc'` creates `{ sort: { order: 'asc' } }`.

A key that is an array index creates an array too: `store.lines[0].name = 'Ana'` creates `{ lines: [{ name: 'Ana' }] }`. When your keys are numeric ids, assign the object first; otherwise the id `1234567` makes an array of that length:

```javascript
store.users = {};
store.users[1234567].name = 'Ana'; // { users: { '1234567': { name: 'Ana' } } }
```

### Maps, Sets and Dates
Their mutator methods are reported like array methods; the values stored inside a `Map` or `Set` are not wrapped, so changes inside them are not reported.

```javascript
const state = DXObject({ seen: new Set() }, { onMutation: console.log });
state.seen.add('a'); // path ['seen'], payload { method: 'add', args: ['a'], result: Set }
```

`has`, `get` and `delete` find an object that was stored through the proxy (`form.seen.add(item)`) whether you give them its proxy or the plain object. A `Map` or a `Set` that you build yourself with the proxies of the tree holds those proxies, and only finds them: build it with `toRaw`, as in `new Set(form.items.map(toRaw))`.

### What is stored
What you assign or pass to a mutator is stored itself, not a copy, and without proxies: each one is replaced by its object, also inside the arrays and objects you build with them. That way the usual `form.items = form.items.filter(…)` or `form.user = { ...form.user, name: 'Eva' }` leave plain data in the tree. It is done in place, so read the value again from the tree to keep observing it:

```javascript
const rest = form.items.filter((item) => item.id !== 1);
form.items = rest;

rest[0].done = true;       // a plain object by now: not reported
form.items[0].done = true; // reported
```

The contents of a `Map`, a `Set`, a class instance or a frozen object are left as they are, and so is the `target` you give to `DXObject`. Build a value first and store it last: a proxy that you put later, directly, in one of the nested objects of a stored value stays there, even if you store it again.

### Shared references and held proxies
A proxy belongs to a path. The same path returns the same proxy for as long as it holds the same object (the elements of an array may get new ones when it is reordered or shortened), and a missing path returns the same ghost (each object remembers the last 1,000 missing keys that were read). An object stored under two paths gets one proxy per path and each reports its own path (`form.a !== form.b`, compare with `toRaw`).

If you hold a proxy while its array is reordered, or the object is moved to another part of the tree (e.g. from one list to another), events keep reporting its current position, and the `depth` limit counts from there. If the object is removed from the tree, the write still happens but no `onMutation` is fired and `onError` is told; creating a new path below it (`removed.a.b = 1`) is dropped and reported, because there is nowhere to create it.

Moved objects are looked for among the plain objects and arrays of the tree, and only when something was stored through a proxy since the last search: changes made directly on the raw data are not noticed. The search goes through the whole tree, so if it is very large, don't keep writing to objects that were removed from it.

You can observe a part of the tree on its own with another `DXObject(form.items, { … })`. Both work on the same objects, but each one only reports the changes made through its own proxies.

### With Vue and other reactive systems

A `DXObject` can wrap an object that is already reactive, and the other way round. Each change is reported once to `onMutation`, and the reactive system sees it too.

-   **`DXObject(reactive({}))`** is the one to prefer: write through the `DXObject`, and read from the reactive object, where what is missing is `undefined` and not a ghost.
-   **`reactive(DXObject({}))`** works as well, but what is missing reads as a ghost wrapped by the other system, so `isGhost` needs that system's raw value (`isGhost(toRaw(state.user))` with the `toRaw` of Vue).

The first form is also the way to use it with other libraries that are built on proxies, such as MobX and Valtio.

### TypeScript
Pass the shape of your data to get typed access to paths that do not exist yet:

```typescript
interface Form { user?: { address?: { city?: string } } }

const form = DXObject<Form>({});
form.user.address.city = 'Madrid'; // no optional chaining needed
```

Nested objects and arrays become readable and writable even when they were optional. Leaf values keep their declared type, and a property declared `X | null` stays `X | null` (`null` is a real value and is not vivified).

That describes how the proxy is read. To store a whole object that leaves out an optional object or array, or to delete one, use the proxy with the type of your data:

```typescript
const data: Form = form; // the same proxy
data.user = {};
delete data.user;
```

---

## Limitations & Best Practices

1.  **Truthiness:** Because accessing non-existent paths returns a "Smart Ghost Proxy", `if (form.user)` will **always evaluate to true**, and `form.user ?? fallback` never reaches `fallback`. For the same reason, `items.filter((item) => !item.done)` leaves out the items that have no `done`, and `JSON.stringify({ notes: form.notes })` writes `{}` for missing `notes`.
    *   *Workaround:* use `isGhost(form.user)`, `'user' in form`, `Object.keys()` / `hasOwnProperty`, or `onUndefined` to return values for properties that do not exist. To send some values elsewhere, `toRaw(form.notes)` or `toRaw(form).notes`.
2.  **Ghost `typeof`:** a ghost is an `object`, except one named like an array mutator (`push`, `sort`, …) or read at the depth limit, which is a `function` so it can be called.
3.  **Prototype keys:** `form.constructor`, `form.__proto__` and `form.prototype` read as `undefined`, so checks like `form.constructor === Object` do not work. Use `Object.getPrototypeOf(form)`.
4.  **`null` and `undefined` values:** a key that exists with the value `null` or `undefined` is not vivified: `form.n.x = 1` throws, as in plain JavaScript. Missing keys are the ones that become ghosts.
5.  **Inherited Setters:** `DXObject` guards the direct key. It cannot intercept logic inside custom setters defined on the prototype chain. If that occurs, `onMutation` is executed as if the mutation happened on the target object path.
6.  **Native objects and classes:** `Date`, `Map`, `Set` and `RegExp` work, and so do class instances, with private fields or without. Their methods, getters and setters run on the raw object: assigning to a setter is reported, but what changes inside them is not, and a missing path is not created there.
    *   A method that reads the private fields of *another* instance needs the raw one: `a.equals(toRaw(b))`. Classes that extend `Array` cannot use private fields.
    *   `new Date(form.when)` loses the milliseconds, because JavaScript converts the proxy to text. Use `new Date(+form.when)`.
7.  **Frozen objects:** a property that is both read-only and non-configurable is returned as the raw value (a proxy cannot return anything else for it), so nested changes below it are not observed. For the same reason, a missing value that a frozen object holds (`Object.freeze({ user: form.user })`) is read as the ghost it was given, and `Object.defineProperty` with such a property keeps a proxy that it is given.
8.  **Cloning:** `structuredClone` cannot clone proxies. Use `structuredClone(toRaw(form))`.
9.  **Reserved names:** a *missing* key reads as `undefined` (not a ghost, and `onUndefined` is not consulted) when its name starts with `__`, `$$` or `@@`, or is `then`, `toJSON`, `asymmetricMatch` or `nodeType`. Promises, `JSON.stringify`, frameworks and test runners read those names to find out what a value is, and a ghost would tell them "yes". They cannot be auto-vivified (`form.a.__meta.label = 'x'` throws); assign the object first (`form.a.__meta = {}`). Existing keys with those names behave normally.
10. **`isProxy`:** reading `isProxy` on any DXObject proxy or ghost returns `true` (a frozen object that has a property with that name gives its own). It is kept for compatibility; prefer `isGhost` / `toRaw`.
11. **Not reported:** changes to symbol keys, `Object.defineProperty` and anything done directly on the raw data.
12. **Array holes:** an index without an element is a missing key, so it reads as a ghost and `JSON.stringify(form)` writes `{}` for it. `JSON.stringify(toRaw(form))` writes `null`, as usual.
13. **Cyclic data:** each path has its own proxy, so data that contains itself has no end when it is read through them: `JSON.stringify(form)` and `join()` throw a `RangeError` instead of the usual `TypeError` or text. Use `toRaw(form)` for those.

---

## ⬆️ Upgrading

From 5.x: version 6 changes what a ghost kept in a variable does after the first write, and stores plain data when you assign objects or arrays made of proxies. In TypeScript, import `MethodMutationPayload` instead of `ArrayMutationPayload`, its former name. From 4.x: version 5 fixed several bugs and changed more behaviors. Both list them under "Behavior changes" in [CHANGELOG.md](CHANGELOG.md).

---

## 📝 License

MIT License.

Copyright © 2026 [OKZGN](https://okzgn.com)
