// \0@oxc-project+runtime@0.160.0/helpers/esm/assertClassBrand.js
function _assertClassBrand(e, t, n) {
	if ("function" == typeof e ? e === t : e.has(t)) return arguments.length < 3 ? t : n;
	throw new TypeError("Private element is not present on this object");
}
// fixtures/syntax/source/static-private-field.js
var Counter = class Counter {
	static is(counter) {
		return _assertClassBrand(Counter, counter, _start)._ === 0;
	}
};
var _start = { _: 0 };
export { Counter };
