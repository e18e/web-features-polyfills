var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var _Counter_instances, _Counter_add;
export class Counter {
    constructor() {
        _Counter_instances.add(this);
    }
    add(n) {
        return __classPrivateFieldGet(this, _Counter_instances, "m", _Counter_add).call(this, n);
    }
}
_Counter_instances = new WeakSet(), _Counter_add = function _Counter_add(n) {
    return n + 1;
};
