# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [6.1.0] - 2026-12-30

### Fixed
- **Vue threw `RangeError: Maximum call stack size exceeded`** when an existing key of `DXObject(reactive({ … }))` was assigned, and when a `DXObject` was given to `ref` or to Vue's `toRaw`. Libraries find out what a value is by reading a property that only their own objects have (`__v_raw`, `$$typeof`, `@@__IMMUTABLE_ITERABLE__@@`), and they got a ghost, which is truthy. Only six of those names were known. They are now recognised by their shape, so it also works with libraries that DXObject knows nothing about.
- `reactive(form)` returned `form` itself, which is not reactive, and `readonly(form)` let the changes through.
- A change made through a proxy that wraps a `DXObject`, such as `reactive(form)`, was not reported to `onMutation`.
- When the wrapped object is a proxy that answers for a name it doesn't list, that answer is given instead of a ghost.

### Behavior changes
- A *missing* key whose name starts with `__`, `$$` or `@@` reads as `undefined` instead of a ghost, so it cannot be auto-vivified: assign the object first (`form.__meta = {}`). Existing keys with those names behave normally.

## [6.0.0] - 2026-12-30

### Behavior changes
These are the places where 6.0.0 behaves differently from 5.0.0 on purpose:
- **A variable that holds a ghost becomes the object it creates.** After `const user = form.user; user.name = 'Ana'`, `user` is that object, like any other proxy of it. If `form.user` is replaced or removed later, the variable keeps the old object: writing through it is reported to `onError` and no longer creates the path again. Read `form.user` again to do that. Until the first change, a ghost still stands for `undefined`, so `form.user = before` stores `undefined`, as it did. A change further down only counts for the objects that it creates: a variable whose object was put there by other means still is a ghost.
- **What you store ends up without proxies.** When you store an array or an object made of proxies, such as `form.items.filter(…)` or `{ ...form.user }`, they are replaced by their objects, in place. Read the value again from the tree to keep observing it.
- **Setters of class instances run on the raw object**, like their getters and methods. What they change inside is not reported separately any more, and one that writes below a missing path throws, as it would without DXObject.
- A `depth` that is not a number falls back to `10`. `''`, `false`, `true` and `[]` meant a depth of 1. An infinite one takes the nearest limit, like any other number out of range (`Infinity` is 100): it fell back to `10`.

### Fixed
- **A ghost kept in a variable lost what was written through it.** `JSON.stringify(user)`, `Object.keys`, spread, `in` and iteration saw an empty object, `delete user.name` did nothing and `form.copy = user` stored `undefined`.
- A ghost read before its path existed only read what was put there later. It now lists, serialises and deletes it too, and the changes made through it go to that object like direct ones (they honour `skipUnchanged` and setters).
- **Edits of an object moved to another part of the tree were not reported.** A proxy held while its object went from one list to another skipped `onMutation`. It now reports the new path, also for an object that was kept elsewhere when its parent was removed, and the `depth` limit counts from where the object is now.
- **Proxies got into the stored data.** After `form.items = form.items.filter(…)`, `structuredClone(toRaw(form))` threw, the payload of `onMutation` had proxies inside, and every previous version of the list stayed in memory.
- `has` and `get` of a `Map` or a `Set` did not find an object given as a proxy.
- **Reading a frozen object threw a `TypeError`** when it had a property called `isProxy`, or held a missing value (`form.snapshot = Object.freeze({ user: form.user })`). `JSON.stringify(form)` and spreading it threw too. Both are read as they are now.
- `Object.defineProperty(form, 'owner', { value: form.user, writable: true })` stored the proxy. It stores its object, as an assignment does.
- Changes in what a getter of a class instance builds on every read (`get items() { return [...this.#items]; }`) were taken for changes in a removed object, so they were not reported.
- Reading a function of a frozen class instance, and assigning to a setter that uses private fields, threw a `TypeError`.
- `push`, `pop` and storing the same object again gave a new proxy to objects that had not moved.
- Every missing key ever read was remembered for as long as its object lived. Each object now remembers its last 1,000 ghosts.
- Looking for a renamed key ran the accessors of the object that contained it.
- **A number too big to be an array index created an array.** `form.log[Date.now()].text = 'x'` was saved by `JSON.stringify` as `{"log":[]}`: the value was a property of an empty array. It now creates an object.
- With `depth: 2`, `form.items.push(x)` was blocked although `form.items[0] = x` was not. Calls now count like writing the first element.
- `Object.freeze` on a ghost, and `Object.defineProperty` at the depth limit, threw without telling `onError`. `Object.setPrototypeOf` did nothing on a ghost, and didn't tell it either.
- The plain objects of another realm (an iframe, `vm`) were treated as class instances, so what their methods changed was not reported.
- TypeScript: a property declared `unknown` did not accept `null` or `undefined`, tuples were typed as arrays, a class with private members lost them (`const data: Form = form` didn't compile) and recursive JSON types were "excessively deep".
- README: it said that prototype keys are blocked everywhere. Strings, functions and what hangs from frozen data are handed out as they are, so check the keys that come from untrusted sources. It now also explains what is stored, how to undo a change, how to read an array that may be missing, how to replace whole objects in TypeScript, what is not reported and what happens with cyclic data.

### Removed
- TypeScript: the `ArrayMutationPayload` type, the former name of `MethodMutationPayload`. Import that one instead: they are the same.

## [5.0.0] - 2026-10-31

### Security
- **Prototype Pollution bypass fixed.** `d.a.__proto__.x = 1` and `d.a.constructor.prototype.x = 1` used to modify `Object.prototype`. Reading `__proto__`, `constructor` or `prototype` through a proxy now returns `undefined` (unless it is an own data property of your object).
- `defineProperty` on dangerous keys, `setPrototypeOf` and `delete` of dangerous keys are blocked on real proxies as well. Every blocked operation is reported through `onError`.
- Objects frozen (or with read-only, non-configurable properties) no longer throw a `TypeError` on read.

### Fixed
- **`push` / `unshift` / `splice` on a missing path** (`data.cart.items.push(x)`, the README's own example) threw `push is not a function`. It now creates the array and emits the same event a real array would.
- **Stale paths after reordering arrays.** After `shift`, `unshift`, `splice`, `sort` or `reverse`, `onMutation` reported the position an element had when it was first read. Paths are now resolved when the event fires, also for proxies and ghosts held across the reorder.
- **Double events when a proxy is assigned back into the tree** (`d.b.ref = d.a; d.b.ref.x = 1` fired twice). Proxies are unwrapped on assignment and in the `args` of mutators.
- `parentProxy` was the raw object when the write went through a ghost. It is now always a proxy.
- `sort()` and `reverse()` returned the raw array, so chained calls escaped observation. They return the proxy.
- `indexOf` / `includes` / `lastIndexOf` could not find raw objects stored in a proxied array.
- A ghost no longer serialises as `{"isProxy":true}`; `Object.keys`, spread and `JSON.stringify` see an empty object.
- `depth: null` meant a depth of 1; it now falls back to the default (10), like any other non-numeric value.
- The depth limit and blocked writes now behave as documented: `onError` is called and nothing throws (they used to throw a `TypeError` in ES modules).
- `Map#size`, `Map` / `Set` iteration and `RegExp` / `Date` accessors threw "incompatible receiver"; class instances with private fields could not be read through getters.
- A write whose receiver is another object (`Object.create(proxy).x = 1`) was reported as a mutation of the tree.
- `delete` on a property that does not exist fired a deletion event.
- `then`, `toJSON` and similar probe keys returned truthy ghosts on real proxies.
- `ghost[Symbol('x')] = 1` created a string key named `"Symbol(x)"`; symbol keys are now rejected on ghosts and reported.
- `d.a.b` returned a new ghost on every read beyond the first level; ghosts are now stable.
- A ghost obtained before its path was created kept returning ghosts after the path existed; it now reads through to the real value.
- Calling `Object.defineProperty` or `Object.freeze` on a ghost silently acted on a throwaway object.
- `onMutation` / `onUndefined` that throw no longer break the operation: they are reported through `onError` (a throwing `onMutation` used to propagate out of assignments on real objects, but not out of ghost writes).

### Added
- `toRaw(value)` and `isGhost(value)` helpers.
- `skipUnchanged` option.
- `Map` (`set`, `delete`, `clear`), `Set` (`add`, `delete`, `clear`) and `Date` (`set*`) mutations are reported with a `{ method, args, result }` payload. `MethodMutationPayload` type (`ArrayMutationPayload` stays as an alias).
- TypeScript: `DXObject<Form>({})` gives typed access through optional paths (`Vivified<T>`, `DeepPartial<T>`); `DXObject({})` is `Record<string, any>`.
- Test suite (`npm test`), type tests (`npm run test:types`) and an ES2015 syntax check (`npm run check:es6`).

### Behavior changes
These are the places where 5.0.0 behaves differently from 4.x on purpose:
- **One proxy per path instead of per object.** An object reachable from two paths gets two proxies (`d.a !== d.b`) and each reports its own path. Before, the first path won for both.
- `d.constructor`, `d.__proto__` and `d.prototype` read as `undefined` (see Security).
- A ghost named like an array mutator (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, or any `arrayMutators` name) has `typeof` `'function'`. It still works as a normal ghost for reads and writes.
- A ghost reached past the depth limit is callable and has `typeof` `'function'`.
- Getters and methods of non-plain objects (class instances, `Date`, `Map`, …) run on the raw object, never on the proxy.
- Blocked operations return without throwing; an `onMutation` or `onUndefined` that throws is routed to `onError`.
- Writing through an object that was removed from the tree applies the write, skips `onMutation` and calls `onError`.
- `JSON.stringify` / `Object.keys` / spread of a ghost give `{}` / `[]` / `{}` (reading `ghost.isProxy` still returns `true`).
- `delete` of a missing property no longer fires `onMutation`.
- A *missing* key named `then`, `toJSON`, `__ngContext__`, `$$typeof`, `asymmetricMatch` or `nodeType` reads as `undefined` instead of a ghost, so it cannot be auto-vivified.
- `Object.defineProperty(d, '__proto__', { …, configurable: false })` throws a `TypeError` (and defines nothing); without `configurable: false` it is dropped silently.
- `onMutation` payloads and `args` contain raw objects, never proxies.
