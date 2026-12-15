var __typeError = (msg) => {
  throw TypeError(msg);
};
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);

// fixtures/syntax/source/static-private-field.js
var _start;
var Counter = class {
  static is(counter) {
    return __privateGet(counter, _start) === 0;
  }
};
_start = new WeakMap();
__privateAdd(Counter, _start, 0);
export {
  Counter
};
