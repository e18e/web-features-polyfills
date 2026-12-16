// fixtures/syntax/source/optional-chaining.js
var cityOf = (user) => {
  var _a, _b;
  return (_b = (_a = user.address) == null ? void 0 : _a.city) == null ? void 0 : _b.toUpperCase();
};
export {
  cityOf
};
