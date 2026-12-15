var __typeError = (msg) => {
  throw TypeError(msg);
};
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
var __privateMethod = (obj, member, method) => (__accessCheck(obj, member, "access private method"), method);

// fixtures/syntax/source/private-method.js
var _Counter_instances, add_fn;
var Counter = class {
  constructor() {
    __privateAdd(this, _Counter_instances);
  }
  add(n) {
    return __privateMethod(this, _Counter_instances, add_fn).call(this, n);
  }
};
_Counter_instances = new WeakSet();
add_fn = function(n) {
  return n + 1;
};
export {
  Counter
};
