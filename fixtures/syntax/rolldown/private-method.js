// \0@oxc-project+runtime@0.160.0/helpers/esm/checkPrivateRedeclaration.js
function _checkPrivateRedeclaration(e, t) {
	if (t.has(e)) throw new TypeError("Cannot initialize the same private elements twice on an object");
}
// \0@oxc-project+runtime@0.160.0/helpers/esm/classPrivateMethodInitSpec.js
function _classPrivateMethodInitSpec(e, a) {
	_checkPrivateRedeclaration(e, a), a.add(e);
}
// \0@oxc-project+runtime@0.160.0/helpers/esm/assertClassBrand.js
function _assertClassBrand(e, t, n) {
	if ("function" == typeof e ? e === t : e.has(t)) return arguments.length < 3 ? t : n;
	throw new TypeError("Private element is not present on this object");
}
// fixtures/syntax/source/private-method.js
var _Counter_brand = /* @__PURE__ */ new WeakSet();
var Counter = class {
	constructor() {
		_classPrivateMethodInitSpec(this, _Counter_brand);
	}
	add(n) {
		return _assertClassBrand(_Counter_brand, this, _add).call(this, n);
	}
};
function _add(n) {
	return n + 1;
}
export { Counter };
